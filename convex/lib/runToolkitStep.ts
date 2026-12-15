import {
  burnsInFast,
  captionLanguageOf,
  captionVideoOf,
  canUseKnownWords,
  MAX_SENT_WORDS,
  withKnownWords,
  wordsRequest,
  type AutomationEdge,
  type AutomationNode,
  followShapeFrom,
  type FileDetails,
  isCaptionStep,
  needsDetails,
  withCaptionSetup,
  getPlatform,
  nodeTypeOf,
  planJobs,
  TemplateError,
  valueSources,
  wantedKind,
  pairs,
} from "@takewon/automation-core";
import { getStep, pictureGivenForVideo } from "@takewon/step-catalog";
import { withTeamSteps } from "./teamSteps";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { knownWordsFor } from "./knownWords";
import { knownDetails } from "./logic";
import { listenRequest, wordsFor } from "./moments";
import { type DisclosureNote, hearFirst } from "./disclosure";
import { startSubtitles } from "./subtitles";
import { captionSetupForWork } from "./kitPicks";
import { brandOfRun, enqueueJob } from "./queue";
import { runPlaceholders } from "./placeholders";
import {
  failStep,
  pairPartners,
  passOver,
  stepSettings,
  templateSteps,
  valuesByFile,
} from "./runNodes";
import {
  MAX_JOBS_PER_STEP,
  MAX_VIDEOS_PER_CLIPS_STEP,
  PAUSE_NOISE,
  PAUSE_SECONDS,
  advance,
  isEmptySetting,
  lookOf,
} from "./runner";
import { filesFor } from "./runStart";

/**
 * Starts a toolkit step: works out its settings and queues one job per file. A caption
 * step may first read its videos' sizes ("size" stage); it comes back here with them.
 */
export async function startToolkitStep(
  ctx: MutationCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  step: Doc<"runSteps">,
  byNode: Map<string, Doc<"runSteps">>,
  sizes?: Map<string, FileDetails | null>,
  /** Whether the step's videos were just transcribed, so nothing is to be heard again. */
  heard = false,
) {
  const now = Date.now();
  await withTeamSteps(ctx, run.organizationId);
  const definition = node.stepId ? getStep(node.stepId) : undefined;
  if (!definition) {
    await failStep(ctx, run, step, byNode, "This step is no longer in the catalog.");
    return;
  }

  // What placeholders can read: every finished step's files and, for a step that ran
  // as a single job, that job's result.
  const steps = await templateSteps(ctx, run, node, byNode);

  const inputs = filesFor(
    wantedKind(definition.primaryInput ?? definition.listInput?.field),
    node,
    run,
    byNode,
  );
  const nodes = run.nodes as AutomationNode[];
  const edges = run.edges as AutomationEdge[];
  // Text and data an earlier step made that this step takes, such as a transcript's
  // captions, and anything this step must switch on for a later step that is waiting.
  const nodeType = nodeTypeOf(node);
  const settings = await stepSettings(ctx, run, node);
  // A step that is no use without a setting nobody has given yet, such as the music it lays
  // under each video, is passed over: the run carries on without what it would have made.
  if (definition.skipsWithout && isEmptySetting(settings[definition.skipsWithout])) {
    await passOver(ctx, run, step, byNode);
    return;
  }
  // Follow the speaker straight after Clips makes the platform's shape unless one was picked.
  const followShape = isEmptySetting(settings.aspect) ? followShapeFrom(node, nodes, edges) : null;
  if (followShape) settings.aspect = followShape;
  let planned: Record<string, unknown>[];
  try {
    planned = planJobs(
      { primaryInput: definition.primaryInput, listInput: definition.listInput },
      settings,
      { inputs, ...(await runPlaceholders(ctx, run, settings)), steps },
    );
  } catch (error) {
    if (!(error instanceof TemplateError)) throw error;
    await failStep(ctx, run, step, byNode, error.message);
    return;
  }
  // A value an earlier step made, such as a transcript's captions, belongs to the file it
  // worked on: each job gets the one made for its own file, and none for a file cut or
  // changed since, which then works it out for itself.
  const primary = definition.primaryInput;
  if (primary) {
    for (const source of valueSources(node, nodes, edges)) {
      const values = await valuesByFile(ctx, byNode.get(source.from.id), source);
      planned = planned.map((input) => {
        const found = values.get(String(input[primary] ?? ""));
        return found === undefined || !isEmptySetting(input[source.field])
          ? input
          : { ...input, [source.field]: found };
      });
    }
  }
  // A step pairing the files of the lines that meet at it gives each job its partner
  // files from the other lines: the one that started from the same upload, or the one in
  // the same place.
  if (primary && pairs(node) && nodeType) {
    const paired = pairPartners(node, run, byNode, nodeType, primary, planned);
    if (typeof paired === "string") {
      await failStep(ctx, run, step, byNode, paired);
      return;
    }
    planned = paired;
  }
  if (planned.length > MAX_JOBS_PER_STEP) {
    await failStep(
      ctx,
      run,
      step,
      byNode,
      `${planned.length} files reached this step; the most it takes at once is ${MAX_JOBS_PER_STEP}.`,
    );
    return;
  }

  // A video step handed a picture can only fail, after a while and in programmers' words,
  // so it stops at once in plain ones and is not tried again.
  const picture = planned
    .map((input) => pictureGivenForVideo(definition, input))
    .find((said) => said !== null);
  if (picture) {
    await failStep(ctx, run, step, byNode, picture);
    return;
  }

  if (isCaptionStep(definition.id)) {
    // The team's word fixes, and its caption style for each video's shape, from Settings,
    // with the caption kit of the run's brand kit (client, "Brand: Me" or team) laid on.
    const setup = await captionSetupForWork(ctx, run);
    const field = definition.primaryInput ?? "";
    const urlOf = (input: Record<string, unknown>) =>
      typeof input[field] === "string" ? (input[field] as string) : "";
    // "Caption video" in another language: the step draws the caption file itself from
    // each video's words, translated and timed (captionTranslation.ts), then burns it in.
    const languages = planned.map(captionLanguageOf);
    const translating =
      definition.id === "video-caption" &&
      languages.some((code) => code !== null) &&
      planned.every(burnsInFast);
    if (translating && !heard && !step.heardWords) {
      // Each video's words first, heard once and kept for every later step.
      const unheard: string[] = [];
      for (const url of new Set(planned.map(urlOf))) {
        if (url && !(await wordsFor(ctx, run.organizationId, url))) unheard.push(url);
      }
      if (unheard.length > 0) {
        const queued = await enqueueAll(
          ctx,
          run,
          step,
          unheard.map((url) => ({ stepId: "media-transcribe", input: listenRequest(url) })),
        );
        if (!queued.ok) {
          await failStep(ctx, run, step, byNode, queued.message);
          return;
        }
        await ctx.db.patch(step._id, {
          status: "running",
          stage: "hear",
          heardWords: true,
          jobIds: queued.jobIds,
          startedAt: step.startedAt ?? now,
        });
        return;
      }
    }
    // The caption file is drawn at the video's own size, so a translating step reads it.
    if (!sizes && (translating || needsDetails(node.input, setup))) {
      const known = knownDetails(run.trigger);
      const unknown = [...new Set(planned.map(urlOf))].filter((url) => url && !known.has(url));
      if (unknown.length > 0) {
        // Read each video's size first; the caption jobs are planned again once it is known.
        const probes = await enqueueAll(
          ctx,
          run,
          step,
          unknown.map((url) => ({ stepId: "media-metadata", input: { media_url: url } })),
        );
        if (!probes.ok) {
          await failStep(ctx, run, step, byNode, probes.message);
          return;
        }
        await ctx.db.patch(step._id, {
          status: "running",
          stage: "size",
          jobIds: probes.jobIds,
          startedAt: now,
        });
        return;
      }
    }
    const details = new Map([...knownDetails(run.trigger), ...(sizes ?? [])]);
    const brandFont = (await brandOfRun(ctx, run)).font;
    planned = planned.map((input) =>
      withCaptionSetup(input, setup, { details: details.get(urlOf(input)), brandFont }),
    );

    if (translating) {
      const captionPlan = planned.map((input, index) => {
        const video = urlOf(input);
        const size = details.get(video);
        return {
          video,
          language: languages[index] ?? "",
          look: lookOf(input.settings),
          // A video whose size could not be read is drawn as a wide 1080p one.
          width: size?.width && size.height ? size.width : 1920,
          height: size?.width && size.height ? size.height : 1080,
        };
      });
      await ctx.db.patch(step._id, {
        status: "running",
        stage: "translate",
        jobIds: [],
        captionPlan,
        startedAt: step.startedAt ?? now,
      });
      await ctx.scheduler.runAfter(0, internal.captionTranslation.translate, {
        runStepId: step._id,
      });
      return;
    }

    // "Caption video" is made the fast way: the timed words first ("listen"), then one
    // quick save that burns them in ("render"). See burn-captions.ts.
    if (definition.id === "video-caption" && planned.every(burnsInFast)) {
      // Words already known (the upload was transcribed when it came in, or the clip was
      // cut from such a video) go with the request, so the video is not heard again.
      const known = await knownWordsFor(
        ctx,
        run,
        [...byNode.values()],
        planned.filter(canUseKnownWords).map(captionVideoOf),
      );
      const words = await enqueueAll(
        ctx,
        run,
        step,
        planned.map((input) => {
          const request = wordsRequest(input);
          const heard = canUseKnownWords(input) ? known.get(captionVideoOf(input)) : undefined;
          return {
            stepId: "media-generate-ass",
            input:
              heard && heard.length <= MAX_SENT_WORDS
                ? withKnownWords(request, heard, details.get(captionVideoOf(input)))
                : request,
          };
        }),
      );
      if (!words.ok) {
        await failStep(ctx, run, step, byNode, words.message);
        return;
      }
      await ctx.db.patch(step._id, {
        status: "running",
        stage: "listen",
        jobIds: words.jobIds,
        startedAt: step.startedAt ?? now,
      });
      return;
    }
  }

  // A step keeping a paid creator's disclosure in every cut hears its videos first.
  let disclosures: DisclosureNote[] = [];
  if (definition.readsWords) {
    const found = await hearFirst(ctx, run, step, byNode, definition, planned, heard);
    if (found === "hearing" || found === "failed") return;
    disclosures = found;
  }

  const queued = await enqueueAll(
    ctx,
    run,
    step,
    planned.map((input) => ({ stepId: definition.id, input })),
  );
  if (!queued.ok) {
    await failStep(ctx, run, step, byNode, queued.message);
    return;
  }
  const { jobIds } = queued;
  await ctx.db.patch(step._id, {
    status: "running",
    stage: undefined,
    jobIds,
    startedAt: step.startedAt ?? now,
    ...(disclosures.length > 0 ? { disclosures } : {}),
  });
}

/**
 * After a step's videos were transcribed to find a paid-ad disclosure ("hear", see
 * lib/disclosure.ts): queues its jobs, which now get the words.
 */
export async function finishHearing(ctx: MutationCtx, run: Doc<"runs">, step: Doc<"runSteps">) {
  const steps = await ctx.db
    .query("runSteps")
    .withIndex("by_run", (q) => q.eq("runId", run._id))
    .take(200);
  const byNode = new Map(steps.map((other) => [other.nodeId, other]));
  const node = (run.nodes as AutomationNode[]).find((candidate) => candidate.id === step.nodeId);
  if (!node) return;
  if (node.kind === "subtitles") await startSubtitles(ctx, run, node, step, byNode);
  else await startToolkitStep(ctx, run, node, step, byNode, undefined, true);
  await advance(ctx, run._id);
}

/** Queues jobs for a step, all or nothing. Returns their ids, or the reason it failed. */
export async function enqueueAll(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  wanted: { stepId: string; input: unknown }[],
): Promise<{ ok: true; jobIds: Id<"jobs">[] } | { ok: false; message: string }> {
  const jobIds: Id<"jobs">[] = [];
  for (const { stepId, input } of wanted) {
    const queued = await enqueueJob(ctx, {
      organizationId: run.organizationId,
      stepId,
      input,
      createdBy: run.startedBy ?? "automation",
      runStepId: step._id,
    });
    if (!queued.ok) {
      // Take back the jobs already queued; none has been sent yet.
      for (const jobId of jobIds) await ctx.db.delete(jobId);
      return { ok: false, message: queued.message };
    }
    jobIds.push(queued.jobId);
  }
  return { ok: true, jobIds };
}

/** First stage of a "clips" step: read each video's length and find its pauses. */
export async function startClips(
  ctx: MutationCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  step: Doc<"runSteps">,
  byNode: Map<string, Doc<"runSteps">>,
  inputs: string[],
) {
  if (!getPlatform(node.input.platform)) {
    await failStep(ctx, run, step, byNode, "Pick a platform for the clips.");
    return;
  }
  if (inputs.length === 0) {
    await failStep(ctx, run, step, byNode, "No video reached this step.");
    return;
  }
  if (inputs.length > MAX_VIDEOS_PER_CLIPS_STEP) {
    await failStep(
      ctx,
      run,
      step,
      byNode,
      `${inputs.length} videos reached this step; the most it takes at once is ${MAX_VIDEOS_PER_CLIPS_STEP}.`,
    );
    return;
  }
  const queued = await enqueueAll(
    ctx,
    run,
    step,
    inputs.flatMap((url) => [
      { stepId: "media-metadata", input: { media_url: url } },
      {
        stepId: "media-silence-detect",
        input: { media_url: url, duration: PAUSE_SECONDS, noise: PAUSE_NOISE },
      },
    ]),
  );
  if (!queued.ok) {
    await failStep(ctx, run, step, byNode, queued.message);
    return;
  }
  await ctx.db.patch(step._id, {
    status: "running",
    stage: "probe",
    jobIds: queued.jobIds,
    startedAt: Date.now(),
  });
}
