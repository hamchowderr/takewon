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
import { withClipInputs } from "./clipTitles";
import { filesFor } from "./runStart";
import { stepsByNode } from "./runSteps";

type StepRequest = Record<string, unknown>;
type Definition = NonNullable<ReturnType<typeof getStep>>;
type StepPatch = Partial<Doc<"runSteps">>;
/** A step passed over for want of a setting it cannot do without. */
const PASSED = Symbol("passed");

/** What every part of starting a toolkit step works from. */
interface Starting {
  ctx: MutationCtx;
  run: Doc<"runs">;
  node: AutomationNode;
  step: Doc<"runSteps">;
  byNode: Map<string, Doc<"runSteps">>;
  definition: Definition;
  now: number;
}

/** Fails the step with `message`. */
const failWith = ({ ctx, run, step, byNode }: Starting, message: string) =>
  failStep(ctx, run, step, byNode, message);

/**
 * Queues `wanted` for the step and marks it running with `patch`; fails the step when the
 * jobs cannot all be queued.
 */
async function queueStage(
  starting: Starting,
  wanted: { stepId: string; input: unknown }[],
  patch: StepPatch,
) {
  const { ctx, run, step } = starting;
  const queued = await enqueueAll(ctx, run, step, wanted);
  if (!queued.ok) {
    await failWith(starting, queued.message);
    return;
  }
  await ctx.db.patch(step._id, { status: "running", jobIds: queued.jobIds, ...patch });
}

/**
 * A value an earlier step made, such as a transcript's captions, belongs to the file it
 * worked on: each job gets the one made for its own file, and none for a file cut or
 * changed since, which then works it out for itself.
 */
async function withMadeValues(
  { ctx, run, node, byNode }: Starting,
  primary: string,
  planned: StepRequest[],
) {
  let filled = planned;
  for (const source of valueSources(
    node,
    run.nodes as AutomationNode[],
    run.edges as AutomationEdge[],
  )) {
    const values = await valuesByFile(ctx, byNode.get(source.from.id), source);
    filled = filled.map((input) => {
      const found = values.get(String(input[primary] ?? ""));
      return found === undefined || !isEmptySetting(input[source.field])
        ? input
        : { ...input, [source.field]: found };
    });
  }
  return filled;
}

/** Why the planned jobs cannot go, in plain words, or null when they can. */
function plannedProblem(definition: Definition, planned: StepRequest[]): string | null {
  if (planned.length > MAX_JOBS_PER_STEP) {
    return `${planned.length} files reached this step; the most it takes at once is ${MAX_JOBS_PER_STEP}.`;
  }
  // A video step handed a picture can only fail, after a while and in programmers' words,
  // so it stops at once in plain ones and is not tried again.
  return (
    planned.map((input) => pictureGivenForVideo(definition, input)).find((said) => said !== null) ??
    null
  );
}

/**
 * The step's jobs, one per file, with their settings worked out. A problem is returned as
 * text; PASSED when the step is passed over for want of a setting.
 */
async function planStep(starting: Starting): Promise<StepRequest[] | string | typeof PASSED> {
  const { ctx, run, node, byNode, definition } = starting;
  // What placeholders can read: every finished step's files and, for a step that ran
  // as a single job, that job's result.
  const steps = await templateSteps(ctx, run, node, byNode);
  const inputs = filesFor(
    wantedKind(definition.primaryInput ?? definition.listInput?.field),
    node,
    run,
    byNode,
  );
  // Text and data an earlier step made that this step takes, such as a transcript's
  // captions, and anything this step must switch on for a later step that is waiting.
  const settings = await stepSettings(ctx, run, node);
  // A step that is no use without a setting nobody has given yet, such as the music it lays
  // under each video, is passed over: the run carries on without what it would have made.
  if (definition.skipsWithout && isEmptySetting(settings[definition.skipsWithout])) {
    return PASSED;
  }
  // Follow the speaker straight after Clips makes the platform's shape unless one was picked.
  const followShape = isEmptySetting(settings.aspect)
    ? followShapeFrom(node, run.nodes as AutomationNode[], run.edges as AutomationEdge[])
    : null;
  if (followShape) settings.aspect = followShape;
  let planned: StepRequest[];
  try {
    planned = planJobs(
      { primaryInput: definition.primaryInput, listInput: definition.listInput },
      settings,
      { inputs, ...(await runPlaceholders(ctx, run, settings)), steps },
    );
  } catch (error) {
    if (!(error instanceof TemplateError)) throw error;
    return error.message;
  }
  const primary = definition.primaryInput;
  if (!primary) return plannedProblem(definition, planned) ?? planned;
  planned = await withMadeValues(starting, primary, planned);
  // A clip's own title, such as the one Best Moments gave it, for a step that writes it.
  planned = await withClipInputs(ctx, definition, node.input, byNode, primary, planned);
  // A step pairing the files of the lines that meet at it gives each job its partner
  // files from the other lines: the one that started from the same upload, or the one in
  // the same place.
  const nodeType = nodeTypeOf(node);
  if (pairs(node) && nodeType) {
    const paired = pairPartners(node, run, byNode, nodeType, primary, planned);
    if (typeof paired === "string") return paired;
    planned = paired;
  }
  return plannedProblem(definition, planned) ?? planned;
}

/** Captioning, once its videos' sizes and words are known. */
interface Captioning {
  planned: StepRequest[];
  urlOf: (input: StepRequest) => string;
  languages: ReturnType<typeof captionLanguageOf>[];
  translating: boolean;
}

/** Each video's words first, heard once and kept for every later step. True when hearing. */
async function hearWordsFirst(starting: Starting, captioning: Captioning) {
  const { ctx, run, step, now } = starting;
  const unheard: string[] = [];
  for (const url of new Set(captioning.planned.map(captioning.urlOf))) {
    if (url && !(await wordsFor(ctx, run.organizationId, url))) unheard.push(url);
  }
  if (unheard.length === 0) return false;
  await queueStage(
    starting,
    unheard.map((url) => ({ stepId: "media-transcribe", input: listenRequest(url) })),
    { stage: "hear", heardWords: true, startedAt: step.startedAt ?? now },
  );
  return true;
}

/**
 * Reads the size of each video not known yet; the caption jobs are planned again once it
 * is. True when reading.
 */
async function readSizesFirst(starting: Starting, captioning: Captioning) {
  const known = knownDetails(starting.run.trigger);
  const unknown = [...new Set(captioning.planned.map(captioning.urlOf))].filter(
    (url) => url && !known.has(url),
  );
  if (unknown.length === 0) return false;
  await queueStage(
    starting,
    unknown.map((url) => ({ stepId: "media-metadata", input: { media_url: url } })),
    { stage: "size", startedAt: starting.now },
  );
  return true;
}

/**
 * "Caption video" in another language: each video's caption file is drawn from its words,
 * translated and timed (captionTranslation.ts), then burnt in.
 */
async function startTranslating(
  { ctx, step, now }: Starting,
  captioning: Captioning,
  details: Map<string, FileDetails | null | undefined>,
) {
  const captionPlan = captioning.planned.map((input, index) => {
    const video = captioning.urlOf(input);
    const size = details.get(video);
    const sized = Boolean(size?.width && size.height);
    return {
      video,
      language: captioning.languages[index] ?? "",
      look: lookOf(input.settings),
      // A video whose size could not be read is drawn as a wide 1080p one.
      width: sized ? size!.width! : 1920,
      height: sized ? size!.height! : 1080,
    };
  });
  await ctx.db.patch(step._id, {
    status: "running",
    stage: "translate",
    jobIds: [],
    captionPlan,
    startedAt: step.startedAt ?? now,
  });
  await ctx.scheduler.runAfter(0, internal.captionTranslation.translate, { runStepId: step._id });
}

/**
 * "Caption video" the fast way: the timed words first ("listen"), then one quick save
 * that burns them in ("render"). See burn-captions.ts. Words already known (the upload
 * was transcribed when it came in, or the clip was cut from such a video) go with the
 * request, so the video is not heard again.
 */
async function startFastCaptions(
  starting: Starting,
  planned: StepRequest[],
  details: Map<string, FileDetails | null | undefined>,
) {
  const { ctx, run, step, byNode, now } = starting;
  const known = await knownWordsFor(
    ctx,
    run,
    [...byNode.values()],
    planned.filter(canUseKnownWords).map(captionVideoOf),
  );
  const wanted = planned.map((input) => {
    const request = wordsRequest(input);
    const words = canUseKnownWords(input) ? known.get(captionVideoOf(input)) : undefined;
    return {
      stepId: "media-generate-ass",
      input:
        words && words.length <= MAX_SENT_WORDS
          ? withKnownWords(request, words, details.get(captionVideoOf(input)))
          : request,
    };
  });
  await queueStage(starting, wanted, { stage: "listen", startedAt: step.startedAt ?? now });
}

/**
 * A caption step: the team's word fixes and caption style for each video's shape, from
 * Settings, with the caption kit of the run's brand kit (client, "Brand: Me" or team)
 * laid on. Returns the jobs to queue as they are, or null when it started its own work.
 */
async function startCaptions(
  starting: Starting,
  planned: StepRequest[],
  sizes: Map<string, FileDetails | null> | undefined,
  heard: boolean,
): Promise<StepRequest[] | null> {
  const { ctx, run, node, step, definition } = starting;
  const setup = await captionSetupForWork(ctx, run);
  const field = definition.primaryInput ?? "";
  const urlOf = (input: StepRequest) =>
    typeof input[field] === "string" ? (input[field] as string) : "";
  const languages = planned.map(captionLanguageOf);
  const translating =
    definition.id === "video-caption" &&
    languages.some((code) => code !== null) &&
    planned.every(burnsInFast);
  const captioning = { planned, urlOf, languages, translating };
  if (translating && !heard && !step.heardWords && (await hearWordsFirst(starting, captioning))) {
    return null;
  }
  // The caption file is drawn at the video's own size, so a translating step reads it.
  const needsSizes = !sizes && (translating || needsDetails(node.input, setup));
  if (needsSizes && (await readSizesFirst(starting, captioning))) return null;
  const details = new Map([...knownDetails(run.trigger), ...(sizes ?? [])]);
  const brandFont = (await brandOfRun(ctx, run)).font;
  const withSetup = planned.map((input) =>
    withCaptionSetup(input, setup, { details: details.get(urlOf(input)), brandFont }),
  );
  if (translating) {
    await startTranslating(starting, { ...captioning, planned: withSetup }, details);
    return null;
  }
  if (definition.id === "video-caption" && withSetup.every(burnsInFast)) {
    await startFastCaptions(starting, withSetup, details);
    return null;
  }
  return withSetup;
}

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
  await withTeamSteps(ctx, run.organizationId);
  const definition = node.stepId ? getStep(node.stepId) : undefined;
  if (!definition) {
    await failStep(ctx, run, step, byNode, "This step is no longer in the catalog.");
    return;
  }
  const starting = { ctx, run, node, step, byNode, definition, now: Date.now() };
  const plan = await planStep(starting);
  if (plan === PASSED) {
    await passOver(ctx, run, step, byNode);
    return;
  }
  if (typeof plan === "string") {
    await failWith(starting, plan);
    return;
  }
  const planned = isCaptionStep(definition.id)
    ? await startCaptions(starting, plan, sizes, heard)
    : plan;
  if (!planned) return;

  // A step keeping a paid creator's disclosure in every cut hears its videos first.
  let disclosures: DisclosureNote[] = [];
  if (definition.readsWords) {
    const found = await hearFirst(ctx, run, step, byNode, definition, planned, heard);
    if (found === "hearing" || found === "failed") return;
    disclosures = found;
  }
  await queueStage(
    starting,
    planned.map((input) => ({ stepId: definition.id, input })),
    {
      stage: undefined,
      startedAt: step.startedAt ?? starting.now,
      ...(disclosures.length > 0 ? { disclosures } : {}),
    },
  );
}

/**
 * After a step's videos were transcribed to find a paid-ad disclosure ("hear", see
 * lib/disclosure.ts): queues its jobs, which now get the words.
 */
export async function finishHearing(ctx: MutationCtx, run: Doc<"runs">, step: Doc<"runSteps">) {
  const byNode = await stepsByNode(ctx, run._id);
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
