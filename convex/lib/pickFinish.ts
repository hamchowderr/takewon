import {
  type AutomationEdge,
  type AutomationNode,
  type BrollMoment,
  brollMomentsFromPicks,
  brollPicksFrom,
  chapterPicksFrom,
  chapterSettings,
  clipRequest,
  clipsKeepShape,
  crowdedWords,
  droppedWords,
  getPlatform,
  keepReadable,
  MAX_MOMENTS,
  momentPicksFrom,
  momentSettings,
  motionBeatsFromPicks,
  motionPicksFrom,
  motionPlanSettings,
  type PlacedPiece,
  planChapters,
  planMoments,
  readFileDetails,
  readModelJson,
  sourceKey,
  tooShortFor,
} from "@takewon/automation-core";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { finishCarouselPick } from "./carousel";
import { type Heard, heardFrom, type PickAnswer, screenMapOf, wordsFor } from "./moments";
import { motionPlanOf } from "./motion";
import { advance } from "./runner";
import { failStep } from "./runNodes";
import { incomingFiles } from "./runStart";
import { enqueueAll } from "./runToolkitStep";
import { stepsByNode } from "./runSteps";

/** What every part of finishing a pick works from. */
interface Picking {
  ctx: MutationCtx;
  run: Doc<"runs">;
  step: Doc<"runSteps">;
  node: AutomationNode;
  byNode: Awaited<ReturnType<typeof stepsByNode>>;
  answers: PickAnswer[];
  heard: Map<string, Heard>;
}

/** Fails the step with `message` and moves the run on. */
async function failPick({ ctx, run, step, byNode }: Picking, message: string) {
  await failStep(ctx, run, step, byNode, message);
  await advance(ctx, run._id);
}

/** Marks the step done with what it placed, passes its files on and moves the run on. */
async function finishWith(
  { ctx, run, step, node, byNode }: Picking,
  placed: Partial<Doc<"runSteps">>,
  pickNote: string | null,
) {
  await ctx.db.patch(step._id, {
    status: "done",
    stage: undefined,
    ...placed,
    ...(pickNote ? { pickNote } : {}),
    outputs: incomingFiles(node, run, byNode),
    finishedAt: Date.now(),
  });
  await advance(ctx, run._id);
}

/** "3 cutaways were left out: their words were …", or null when nothing was. */
function leftOut(dropped: number, one: string, many: string): string | null {
  if (dropped === 0) return null;
  return `${dropped} ${dropped === 1 ? `${one} was` : `${many} were`} left out: ${dropped === 1 ? "its words were" : "their words were"} not in the transcript word for word.`;
}

/**
 * Places each video's picks on its words with `place`, skipping videos without words.
 * Returns what was placed, by video, and how many picks were dropped.
 */
async function placeEach<T>(
  { ctx, run, answers }: Picking,
  place: (
    words: Awaited<ReturnType<typeof wordsFor>> & object,
    answer: unknown,
    url: string,
  ) => {
    placed: T;
    dropped: number;
  },
) {
  const placed: { url: string; placed: T }[] = [];
  let dropped = 0;
  for (const { url, answer } of answers) {
    const spoken = await wordsFor(ctx, run.organizationId, url);
    if (!spoken) continue;
    const one = place(spoken, readModelJson(answer), url);
    dropped += one.dropped;
    placed.push({ url, placed: one.placed });
  }
  return { placed, dropped };
}

/** B-Roll plan: where each cutaway goes, on the words it covers. */
async function finishBrollPlan(picking: Picking) {
  const { placed, dropped } = await placeEach<BrollMoment[]>(picking, (spoken, json) => {
    const one = brollMomentsFromPicks(spoken.words, brollPicksFrom(json));
    return { placed: one.moments, dropped: one.dropped };
  });
  const aiPlan = placed.map(({ url, placed: cutaways }) => ({ source: url, cutaways }));
  await finishWith(picking, { aiPlan }, leftOut(dropped, "cutaway", "cutaways"));
}

/** Motion plan: which motion piece plays on which words, as the setup allows. */
async function finishMotionPlan(picking: Picking) {
  const { ctx, run, node } = picking;
  const { setup } = await motionPlanOf(
    ctx,
    run,
    node.id,
    run.nodes as AutomationNode[],
    run.edges as AutomationEdge[],
  );
  const allowed = motionPlanSettings(setup, 0, node.input);
  const { placed, dropped } = await placeEach<PlacedPiece[]>(picking, (spoken, json) => {
    const one = motionBeatsFromPicks(spoken.words, motionPicksFrom(json), allowed);
    return { placed: one.beats, dropped: one.dropped };
  });
  const aiPlan = placed.map(({ url, placed: beats }) => ({ source: url, beats }));
  await finishWith(picking, { aiPlan }, leftOut(dropped, "piece", "pieces"));
}

/** Chapters: where each one starts, on its opening words. Done once they are placed. */
async function finishChapters(picking: Picking) {
  const settings = chapterSettings(picking.node.input);
  const { placed, dropped } = await placeEach(picking, (spoken, json, url) => {
    const length = picking.heard.get(url)?.duration ?? spoken.duration;
    const one = planChapters(spoken.words, chapterPicksFrom(json), settings, length);
    return { placed: one.chapters, dropped: one.dropped };
  });
  const chapters = placed.flatMap(({ url, placed: found }) =>
    found.map((chapter) => ({ source: url, ...chapter })),
  );
  if (chapters.length === 0) {
    await failPick(picking, "No chapters could be placed in the transcript.");
    return;
  }
  const note =
    dropped > 0
      ? `${dropped} ${dropped === 1 ? "chapter was" : "chapters were"} left out: its opening was not in the transcript word for word, or it was under 10 seconds.`
      : null;
  await finishWith(picking, { chapters }, note);
}

type Moments = NonNullable<Doc<"runSteps">["moments"]>;
type Sources = NonNullable<Doc<"runSteps">["sources"]>;

/** Moments already picked from a video, to keep clear of when the step asks. */
async function pickedBefore({ ctx, run }: Picking, url: string) {
  const picked = await ctx.db
    .query("pickedMoments")
    .withIndex("by_source", (q) =>
      q.eq("organizationId", run.organizationId).eq("source", sourceKey(url)),
    )
    .take(500);
  return picked.map(({ start, end }) => ({ start, end }));
}

/** A video's picture and sound, kept so its moments can be opened in a video editor. */
function sourceOf(url: string, heard: Heard | undefined, duration: number) {
  const details = readFileDetails(heard?.metadata);
  if (!details?.fps || !details.width || !details.height) return null;
  return {
    url,
    fps: details.fps,
    width: details.width,
    height: details.height,
    duration,
    hasAudio: details.hasAudio ?? true,
    ...(details.audioChannels ? { audioChannels: details.audioChannels } : {}),
    ...(details.audioSampleRate ? { audioSampleRate: details.audioSampleRate } : {}),
  };
}

/**
 * Best Moments: places each video's picks for the platform. A problem with a video
 * (too short for the platform) is returned as text.
 */
async function placeMoments(
  picking: Picking,
  settings: ReturnType<typeof momentSettings>,
  platform: NonNullable<ReturnType<typeof getPlatform>>,
): Promise<{ problem: string } | { moments: Moments; sources: Sources; note: string | null }> {
  const moments: Moments = [];
  const sources: Sources = [];
  const total = { notInTranscript: 0, wrongLength: 0, overlapping: 0 };
  let crowded = 0;
  let unchecked = false;
  // Skipping crowded slides places every pick, then keeps the best that can be read.
  const placing = settings.skipCrowded ? { ...settings, count: MAX_MOMENTS } : settings;
  for (const { url, answer } of picking.answers) {
    const spoken = await wordsFor(picking.ctx, picking.run.organizationId, url);
    if (!spoken) continue;
    const duration = picking.heard.get(url)?.duration ?? spoken.duration;
    const short = tooShortFor(platform, duration);
    if (short) return { problem: short };
    const avoid = settings.skipPicked ? await pickedBefore(picking, url) : [];
    const picks = momentPicksFrom(readModelJson(answer));
    const plan = planMoments(spoken.words, picks, placing, avoid, duration);
    let placed = plan.moments;
    if (settings.skipCrowded) {
      const map = await screenMapOf(picking.ctx, picking.run.organizationId, url);
      const readable = keepReadable(placed, map, settings.count);
      placed = readable.kept;
      crowded += readable.crowded;
      unchecked ||= map === null;
    }
    total.notInTranscript += plan.dropped.notInTranscript;
    total.wrongLength += plan.dropped.wrongLength;
    total.overlapping += plan.dropped.overlapping;
    moments.push(...placed.map((moment) => ({ source: url, ...moment })));
    const source = sourceOf(url, picking.heard.get(url), duration);
    if (source) sources.push(source);
  }
  const notes = [
    droppedWords(total),
    crowdedWords(crowded),
    unchecked ? "Slides could not be checked, so some clips may be on crowded slides." : null,
  ];
  return { moments, sources, note: notes.filter(Boolean).join(" ") || null };
}

/** Best Moments: keeps what fits, remembers it as picked and queues one cut per moment. */
async function finishMoments(picking: Picking) {
  const { ctx, run, step } = picking;
  const settings = momentSettings(picking.node.input);
  const platform = getPlatform(settings.platform);
  if (!platform) {
    await failPick(picking, "Pick a platform for the clips.");
    return;
  }
  const placed = await placeMoments(picking, settings, platform);
  if ("problem" in placed) {
    await failPick(picking, placed.problem);
    return;
  }
  const { moments, sources, note } = placed;
  if (moments.length === 0) {
    const skipped = settings.skipPicked
      ? " Moments already picked from this video are skipped."
      : "";
    await failPick(picking, `No moment could be used.${note ? ` ${note}` : ""}${skipped}`);
    return;
  }
  for (const moment of moments) {
    await ctx.db.insert("pickedMoments", {
      organizationId: run.organizationId,
      source: sourceKey(moment.source),
      start: moment.start,
      end: moment.end,
      runId: run._id,
    });
  }
  const plan = moments.map((moment, index) => ({
    source: moment.source,
    part: index + 1,
    parts: moments.length,
    start: moment.start,
    seconds: Math.round((moment.end - moment.start) * 1000) / 1000,
  }));
  const keepShape = clipsKeepShape(
    step.nodeId,
    run.nodes as AutomationNode[],
    run.edges as AutomationEdge[],
  );
  const queued = await enqueueAll(
    ctx,
    run,
    step,
    plan.map((clip) => ({
      stepId: "ffmpeg-compose",
      // Moments handed straight to Follow the speaker keep the whole picture to follow in.
      input: keepShape
        ? clipRequest(clip.source, clip, "original")
        : clipRequest(clip.source, clip, platform.frame, platform.box),
    })),
  );
  if (!queued.ok) {
    await failPick(picking, queued.message);
    return;
  }
  await ctx.db.patch(step._id, {
    stage: "cut",
    jobIds: queued.jobIds,
    plan,
    sources,
    moments,
    ...(note ? { pickNote: note } : {}),
  });
  await advance(ctx, run._id);
}

const FINISH_BY_KIND: Partial<Record<AutomationNode["kind"], (picking: Picking) => Promise<void>>> =
  {
    "broll-plan": finishBrollPlan,
    "motion-plan": finishMotionPlan,
    chapters: finishChapters,
  };

/**
 * Last stage of the pick: places the model's picks on each video's words, keeps what fits
 * and, for Best Moments, queues one cut per moment. Chapters is done here.
 */
export async function finishPicking(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  answers: PickAnswer[],
) {
  const byNode = await stepsByNode(ctx, run._id);
  const node = (run.nodes as AutomationNode[]).find((candidate) => candidate.id === step.nodeId);
  if (!node) return;
  if (node.kind === "carousel") {
    await finishCarouselPick(ctx, run, step, node, byNode, answers);
    return;
  }
  const jobs = (await Promise.all(step.jobIds.map((id) => ctx.db.get(id)))).filter(
    (job): job is Doc<"jobs"> => job !== null,
  );
  const heard = new Map(heardFrom(jobs).map((one) => [one.url, one]));
  const picking = { ctx, run, step, node, byNode, answers, heard };
  await (FINISH_BY_KIND[node.kind] ?? finishMoments)(picking);
}
