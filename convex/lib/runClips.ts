import {
  burnsInFast,
  captionLanguageOf,
  canUseKnownWords,
  MAX_SENT_WORDS,
  withKnownWords,
  wordsRequest,
  type AutomationEdge,
  type AutomationNode,
  clipRequest,
  clipsKeepShape,
  followShapeFrom,
  followedInClips,
  captionedInClips,
  followSize,
  frameSize,
  wordsInClip,
  type Platform,
  followRange,
  FOLLOW_SPEAKER_STEP,
  withCaptionSetup,
  durationOf,
  getPlatform,
  tooShortFor,
  parseSilences,
  planClips,
  planJobs,
  readFileDetails,
  TemplateError,
  valueSources,
} from "@takewon/automation-core";
import { withTeamSteps } from "./teamSteps";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { collectUrls } from "./outputs";
import { END_SLACK } from "./knownWords";
import { wordsFor } from "./moments";
import { captionSetupForWork } from "./kitPicks";
import { brandOfRun } from "./queue";
import { runPlaceholders } from "./placeholders";
import { type ClipsPlan, MAX_JOBS_PER_STEP, isEmptySetting } from "./runner";
import { failStep, stepSettings, templateSteps } from "./runNodes";
import { enqueueAll } from "./runToolkitStep";

/** Second stage of a "clips" step: plan the cuts and queue one job per clip. */
export async function cutClips(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  probes: Doc<"jobs">[],
) {
  const steps = await ctx.db
    .query("runSteps")
    .withIndex("by_run", (q) => q.eq("runId", run._id))
    .take(200);
  const byNode = new Map(steps.map((other) => [other.nodeId, other]));
  const node = (run.nodes as AutomationNode[]).find((candidate) => candidate.id === step.nodeId);
  const platform = getPlatform(node?.input.platform);
  if (!platform) {
    await failStep(ctx, run, step, byNode, "Pick a platform for the clips.");
    return;
  }

  const plan: NonNullable<Doc<"runSteps">["plan"]> = [];
  const sources: NonNullable<Doc<"runSteps">["sources"]> = [];
  // Probes come in pairs per video: its metadata, then its pauses.
  for (let i = 0; i + 1 < probes.length; i += 2) {
    const [metadata, silence] = [probes[i], probes[i + 1]];
    const source = (metadata.input as { media_url: string }).media_url;
    const duration = metadata.status === "done" ? durationOf(metadata.result) : null;
    if (duration === null) {
      await failStep(
        ctx,
        run,
        step,
        byNode,
        metadata.error ?? "Could not read how long the video is.",
      );
      return;
    }
    const short = tooShortFor(platform, duration);
    if (short) {
      await failStep(ctx, run, step, byNode, short);
      return;
    }
    // Kept so the cuts can be opened in a video editor. A video whose frame rate or
    // picture size could not be read is still cut, it just cannot be exported.
    const details = readFileDetails(metadata.result);
    if (details?.fps && details.width && details.height) {
      sources.push({
        url: source,
        fps: details.fps,
        width: details.width,
        height: details.height,
        duration,
        hasAudio: details.hasAudio ?? true,
        ...(details.audioChannels ? { audioChannels: details.audioChannels } : {}),
        ...(details.audioSampleRate ? { audioSampleRate: details.audioSampleRate } : {}),
      });
    }
    // Without the pauses the video is still cut, just evenly.
    const pauses = silence.status === "done" ? parseSilences(silence.result) : [];
    for (const clip of planClips(duration, pauses, platform.maxSeconds)) {
      plan.push({ source, ...clip });
    }
  }
  if (plan.length === 0) {
    await failStep(ctx, run, step, byNode, "The video is too short to cut.");
    return;
  }
  if (plan.length > MAX_JOBS_PER_STEP) {
    await failStep(
      ctx,
      run,
      step,
      byNode,
      `That would make ${plan.length} clips; the most one step makes is ${MAX_JOBS_PER_STEP}.`,
    );
    return;
  }

  // When the clips' captions can be burned in as each clip is saved, each clip's caption
  // file is made first ("words"); the clips are saved once those are in.
  const captionFiles = await clipCaptionFiles(ctx, run, step, byNode, plan, platform);
  if (captionFiles === "failed") return;
  if (captionFiles) {
    const queued = await enqueueAll(
      ctx,
      run,
      step,
      captionFiles.map((input) => ({ stepId: "media-generate-ass", input })),
    );
    if (!queued.ok) {
      await failStep(ctx, run, step, byNode, queued.message);
      return;
    }
    await ctx.db.patch(step._id, { stage: "words", jobIds: queued.jobIds, plan, sources });
    return;
  }
  await saveClips(ctx, run, step, byNode, plan, sources, null);
}

/**
 * The caption file requests for each planned clip, when Caption video comes after the
 * clips (or after the Follow the speaker they do) and can be burned in as each clip is
 * saved: its captions come from the upload's own words, known for the whole clip, and the
 * clip's picture size is known. Null when Caption video does its own work; "failed" when
 * the step was failed.
 */
async function clipCaptionFiles(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  byNode: Map<string, Doc<"runSteps">>,
  plan: ClipsPlan,
  platform: Platform,
): Promise<Record<string, unknown>[] | null | "failed"> {
  const nodes = run.nodes as AutomationNode[];
  const edges = run.edges as AutomationEdge[];
  const found = captionedInClips(step.nodeId, nodes, edges);
  if (!found) return null;
  const { caption, follow } = found;
  // The picture size each clip is saved at, which its captions are drawn for.
  const size = follow
    ? followSize(
        isEmptySetting(follow.input.aspect)
          ? followShapeFrom(follow, nodes, edges)
          : follow.input.aspect,
        follow.input.output_width,
      )
    : frameSize(platform.frame);
  if (!size) return null;
  // Text an earlier step made for the captions belongs to the files it worked on.
  if (valueSources(caption, nodes, edges).length > 0) return null;

  await withTeamSteps(ctx, run.organizationId);
  const settings = await stepSettings(ctx, run, caption);
  let planned: Record<string, unknown>[];
  try {
    planned = planJobs({ primaryInput: "video_url" }, settings, {
      inputs: plan.map((clip) => clip.source),
      ...(await runPlaceholders(ctx, run, settings)),
      steps: await templateSteps(ctx, run, caption, byNode),
    });
  } catch (error) {
    if (!(error instanceof TemplateError)) throw error;
    await failStep(ctx, run, step, byNode, error.message);
    return "failed";
  }
  // Typed captions, and captions in another language, are made by Caption video itself.
  if (!planned.every((input) => burnsInFast(input) && canUseKnownWords(input))) return null;
  if (planned.some((input) => captionLanguageOf(input) !== null)) return null;

  const setup = await captionSetupForWork(ctx, run);
  const brandFont = (await brandOfRun(ctx, run)).font;
  const spoken = new Map<string, Awaited<ReturnType<typeof wordsFor>>>();
  const requests: Record<string, unknown>[] = [];
  for (const [index, clip] of plan.entries()) {
    if (!spoken.has(clip.source)) {
      spoken.set(clip.source, await wordsFor(ctx, run.organizationId, clip.source));
    }
    const heard = spoken.get(clip.source);
    if (!heard || heard.duration + END_SLACK < clip.start + clip.seconds) return null;
    const words = wordsInClip(heard.words, clip.start, clip.seconds);
    if (words.length > MAX_SENT_WORDS) return null;
    const input = withCaptionSetup(planned[index], setup, { details: size, brandFont });
    requests.push(withKnownWords(wordsRequest(input), words, size));
  }
  return requests;
}

/**
 * Last stage of a "clips" step: one save per clip. Clips handed only to Follow the speaker
 * are followed straight from their stretch of the video, and `captions` (one caption file
 * per clip) are burned in by the same save; the steps whose work that was hand the clips
 * on as they are.
 */
async function saveClips(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  byNode: Map<string, Doc<"runSteps">>,
  plan: ClipsPlan,
  sources: Doc<"runSteps">["sources"],
  captions: string[] | null,
) {
  const nodes = run.nodes as AutomationNode[];
  const edges = run.edges as AutomationEdge[];
  const node = nodes.find((candidate) => candidate.id === step.nodeId);
  const platform = getPlatform(node?.input.platform);
  if (!platform) {
    await failStep(ctx, run, step, byNode, "Pick a platform for the clips.");
    return;
  }
  const follow = followedInClips(step.nodeId, nodes, edges);
  const caption = captions ? captionedInClips(step.nodeId, nodes, edges)?.caption : undefined;
  let wanted: { stepId: string; input: unknown }[];
  if (follow) {
    const settings = await stepSettings(ctx, run, follow);
    if (isEmptySetting(settings.aspect)) settings.aspect = followShapeFrom(follow, nodes, edges);
    try {
      wanted = planJobs({ primaryInput: "video_url" }, settings, {
        inputs: plan.map((clip) => clip.source),
        ...(await runPlaceholders(ctx, run, settings)),
        steps: await templateSteps(ctx, run, follow, byNode),
      }).map((request, index) => ({
        stepId: FOLLOW_SPEAKER_STEP,
        input: {
          ...followRange(request, plan[index]),
          ...(captions ? { subtitles_url: captions[index] } : {}),
        },
      }));
    } catch (error) {
      if (!(error instanceof TemplateError)) throw error;
      await failStep(ctx, run, step, byNode, error.message);
      return;
    }
  } else {
    const keepShape = clipsKeepShape(step.nodeId, nodes, edges);
    wanted = plan.map((clip, index) => ({
      stepId: "ffmpeg-compose",
      // Clips handed straight to Follow the speaker keep the whole wide picture to follow in.
      input: keepShape
        ? clipRequest(clip.source, clip, "original")
        : clipRequest(clip.source, clip, platform.frame, platform.box, captions?.[index]),
    }));
  }
  const queued = await enqueueAll(ctx, run, step, wanted);
  if (!queued.ok) {
    await failStep(ctx, run, step, byNode, queued.message);
    return;
  }
  const doneFor = [follow?.id, caption?.id].filter((id): id is string => id !== undefined);
  await ctx.db.patch(step._id, {
    stage: "cut",
    jobIds: queued.jobIds,
    plan,
    sources,
    ...(doneFor.length > 0 ? { doneFor } : {}),
  });
}

/**
 * The caption files of a "clips" step are in ("words"): each clip is saved with its own
 * burned in.
 */
export async function saveCaptionedClips(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  files: Doc<"jobs">[],
) {
  const steps = await ctx.db
    .query("runSteps")
    .withIndex("by_run", (q) => q.eq("runId", run._id))
    .take(200);
  const byNode = new Map(steps.map((other) => [other.nodeId, other]));
  if (!step.plan) {
    await failStep(ctx, run, step, byNode, "The clips were not planned.");
    return;
  }
  // When a caption file could not be made, the clips are saved as they are and Caption
  // video makes the captions itself.
  const captions = files.map((job) =>
    job.status === "done" ? (job.outputs[0] ?? collectUrls(job.result)[0] ?? "") : "",
  );
  const allMade = captions.length === step.plan.length && captions.every((url) => url !== "");
  await saveClips(ctx, run, step, byNode, step.plan, step.sources, allMade ? captions : null);
}
