import {
  CAROUSEL_FRAME_LAYOUTS,
  carouselNodeSettings,
  EDIT_STYLE_KIND,
  type AutomationEdge,
  type AutomationNode,
  chooseFiles,
  downstreamOf,
  failsOver,
  isWorkflowReview,
  nodeTypeOf,
  settingsForLaterSteps,
  type TemplateContext,
  upstreamOf,
  valueFrom,
  wantedKind,
  withBrand,
  withStart,
  fileFields,
  joinOf,
  partnersOf,
  readSource,
} from "@takewon/automation-core";
import { startSend } from "./send";
import { startAgentStep } from "./agentStep";
import { type Item } from "./items";
import { getStep } from "@takewon/step-catalog";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { startAutomationStep } from "./chain";
import { cutListOf } from "./exports";
import { startIf, startWait } from "./logic";
import { startListening } from "./moments";
import { isPlaceKind } from "./motion";
import { startFootageCheck } from "./footage";
import { startSubtitles } from "./subtitles";
import { brandOfRun } from "./queue";
import { startApproval } from "./runner";
import { filesFor, incomingFiles, outputsToward } from "./runStart";
import { startClips, startToolkitStep } from "./runToolkitStep";

export async function failStep(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  byNode: Map<string, Doc<"runSteps">>,
  error: string,
) {
  const now = Date.now();
  const edges = run.edges as AutomationEdge[];
  const node = (run.nodes as AutomationNode[]).find((other) => other.id === step.nodeId);
  // With a way for when it fails, the files it was given go that way instead, so a step
  // hung there can try something else with them. advance() passes over the usual way.
  const handled = node !== undefined && failsOver(node.id, edges);
  await ctx.db.patch(step._id, {
    status: "failed",
    error,
    startedAt: step.startedAt ?? now,
    finishedAt: now,
    retryAt: undefined,
    retryError: undefined,
    ...(handled ? { outputs: incomingFiles(node, run, byNode) } : {}),
  });
  if (handled) return;
  // Whatever this step fed can no longer run. Other branches carry on.
  for (const nodeId of downstreamOf(step.nodeId, run.edges as AutomationEdge[])) {
    const below = byNode.get(nodeId);
    if (below && below.status === "pending") {
      await ctx.db.patch(below._id, { status: "skipped", finishedAt: now });
    }
  }
}

/** Marks a step passed over, with nothing made, and every step after it with it. */
export async function passOver(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  byNode: Map<string, Doc<"runSteps">>,
) {
  const now = Date.now();
  await ctx.db.patch(step._id, { status: "skipped", startedAt: now, finishedAt: now });
  for (const nodeId of downstreamOf(step.nodeId, run.edges as AutomationEdge[])) {
    const below = byNode.get(nodeId);
    if (below && below.status === "pending") {
      await ctx.db.patch(below._id, { status: "skipped", finishedAt: now });
    }
  }
}

export async function startNode(
  ctx: MutationCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  step: Doc<"runSteps">,
  byNode: Map<string, Doc<"runSteps">>,
) {
  const now = Date.now();

  // A step that is turned off does none of its work and hands its files straight on, and
  // so does Follow the speaker when the Clips step before it already followed each clip.
  const doneBefore = [...byNode.values()].some((other) => other.doneFor?.includes(node.id));
  if ((node.off && node.kind !== "if") || doneBefore) {
    await ctx.db.patch(step._id, {
      status: "done",
      outputs: incomingFiles(node, run, byNode),
      startedAt: now,
      finishedAt: now,
    });
    return;
  }

  // A workflow's review is for files that go out, so a run that already failed skips it.
  if (isWorkflowReview(node)) {
    const failed = [...byNode.values()].some(
      (other) =>
        other.status === "failed" && !failsOver(other.nodeId, run.edges as AutomationEdge[]),
    );
    if (failed) {
      await ctx.db.patch(step._id, { status: "skipped", startedAt: now, finishedAt: now });
      return;
    }
  }

  if (node.kind === "approval") {
    await startApproval(ctx, run, node, step, incomingFiles(node, run, byNode));
    return;
  }

  if (node.kind === "clips") {
    await startClips(ctx, run, node, step, byNode, filesFor("video", node, run, byNode));
    return;
  }

  if (
    node.kind === "moments" ||
    node.kind === "chapters" ||
    node.kind === "broll" ||
    node.kind === "broll-plan" ||
    node.kind === "motion-plan" ||
    node.kind === "carousel"
  ) {
    // Chapters reads speech, so an audio file will do; moments are cut from a video, and
    // B-Roll is laid over one.
    // A carousel needs only speech too, unless its slides show pictures from the video.
    const kind =
      node.kind === "chapters" ||
      (node.kind === "carousel" &&
        !CAROUSEL_FRAME_LAYOUTS.includes(carouselNodeSettings(node.input).layout))
        ? "media"
        : "video";
    await startListening(ctx, run, node, step, byNode, filesFor(kind, node, run, byNode));
    return;
  }

  if (isPlaceKind(node.kind)) {
    await startListening(ctx, run, node, step, byNode, filesFor("video", node, run, byNode));
    return;
  }

  if (node.kind === "footage-check") {
    await startFootageCheck(ctx, run, node, step, byNode);
    return;
  }

  if (node.kind === "subtitles") {
    await startSubtitles(ctx, run, node, step, byNode);
    return;
  }

  if (node.kind === "if") {
    await startIf(ctx, run, node, step, byNode);
    return;
  }

  if (node.kind === "wait") {
    await startWait(ctx, run, node, step, byNode);
    return;
  }

  if (node.kind === "send") {
    await startSend(ctx, run, node, step, byNode);
    return;
  }

  if (node.kind === "agent") {
    await startAgentStep(ctx, run, node, step, byNode);
    return;
  }

  if (node.kind === "automation") {
    await startAutomationStep(ctx, run, node, step, byNode, incomingFiles(node, run, byNode));
    return;
  }

  if (node.kind === EDIT_STYLE_KIND) {
    // Its style was laid onto the steps after it when the run started; it hands its files on.
    await ctx.db.patch(step._id, {
      status: "done",
      outputs: incomingFiles(node, run, byNode),
      startedAt: now,
      finishedAt: now,
    });
    return;
  }

  if (node.kind === "export") {
    // The timeline files are made from the cuts when someone downloads them, so all this
    // step does is make sure there are cuts to open, and hand its files on.
    if (!(await cutListOf(ctx, run, [...byNode.values()]))) {
      await failStep(
        ctx,
        run,
        step,
        byNode,
        "No cuts reached this step. Put it after a step that cuts the recording, such as Clips for a platform or Best Moments.",
      );
      return;
    }
    await ctx.db.patch(step._id, {
      status: "done",
      outputs: incomingFiles(node, run, byNode),
      startedAt: now,
      finishedAt: now,
    });
    return;
  }

  await startToolkitStep(ctx, run, node, step, byNode);
}

/**
 * A named value an earlier step made, by the file each of its jobs worked on: for a
 * transcript step, each file's captions.
 */
export async function valuesByFile(
  ctx: MutationCtx,
  step: Doc<"runSteps"> | undefined,
  source: { value: string; from: AutomationNode },
): Promise<Map<string, unknown>> {
  const found = new Map<string, unknown>();
  const field = getStep(source.from.stepId ?? "")?.primaryInput;
  if (!step || step.status !== "done" || !field) return found;
  for (const jobId of step.jobIds) {
    const job = await ctx.db.get(jobId);
    if (job?.status !== "done") continue;
    const file = (job.input as Record<string, unknown>)[field];
    const value = valueFrom(source.from.stepId ?? "", source.value, job.result);
    if (typeof file === "string" && value !== undefined) found.set(file, value);
  }
  return found;
}

/**
 * Each job's partner files from the other lines meeting at a pairing step, or a plain
 * reason a job has none. A file field already given a fixed address keeps it.
 */
export function pairPartners(
  node: AutomationNode,
  run: Doc<"runs">,
  byNode: Map<string, Doc<"runSteps">>,
  nodeType: NonNullable<ReturnType<typeof nodeTypeOf>>,
  primary: string,
  planned: Record<string, unknown>[],
): Record<string, unknown>[] | string {
  const mode = joinOf(node) as "source" | "position";
  const [first, ...others] = upstreamOf(node.id, run.edges as AutomationEdge[]);
  if (!first || others.length === 0) return planned;
  const known = new Map<string, Item>();
  for (const other of byNode.values()) {
    for (const item of (other.items ?? []) as Item[]) known.set(item.url, item);
  }
  const traced = (url: string) => ({ url, source: known.get(url)?.source ?? url });
  const nameOf = (url: string) => decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() ?? url);
  const main = planned.map((input) => traced(String(input[primary] ?? "")));

  let result = planned;
  for (const field of fileFields(nodeType)) {
    // Only fields that take a kind of media, so an address to call back is never paired.
    if (field === primary || wantedKind(field) === "any") continue;
    const set = readSource(node.input[field]);
    const from =
      set.from === "auto"
        ? others
        : set.from === "step" && others.includes(set.id)
          ? [set.id]
          : null;
    if (!from) continue;
    const pool = chooseFiles(wantedKind(field), [
      from.flatMap((id) => outputsToward(byNode.get(id), node, run)),
    ]);
    if (pool.length === 0) continue;
    const partners = partnersOf(mode, main, pool.map(traced));
    const missing = partners.findIndex((partner) => partner === null);
    if (missing >= 0) {
      const file = nameOf(main[missing].url);
      return mode === "source"
        ? `Nothing from the other line started from the same upload as ${file}, so it has nothing to be paired with.`
        : `The other line handed on fewer files than the first, so ${file} has nothing to be paired with.`;
    }
    result = result.map((input, index) => ({ ...input, [field]: partners[index] }));
  }
  return result;
}

/**
 * What placeholders can read of every finished step: its files and, for a step that ran
 * as a single job, that job's result. An Agent step's result is its answer; its `answer`
 * is the one for the file a job works on (see answersByFile).
 */
export async function templateSteps(
  ctx: QueryCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  byNode: Map<string, Doc<"runSteps">>,
): Promise<TemplateContext["steps"]> {
  const steps: TemplateContext["steps"] = {};
  let all: Doc<"runSteps">[] | null = null;
  for (const [nodeId, other] of byNode) {
    if (other.status !== "done") continue;
    const only =
      other.answer === undefined && other.jobIds.length === 1
        ? await ctx.db.get(other.jobIds[0])
        : null;
    const urls = outputsToward(other, node, run);
    steps[nodeId] = { url: urls[0], urls, result: other.answer ?? only?.result };
    const kind = (run.nodes as AutomationNode[]).find((one) => one.id === nodeId)?.kind;
    if (kind !== "agent" || other.answer === undefined) continue;
    all ??= await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .take(400);
    const files = all.filter((one) => one.parentStepId === other._id);
    if (files.length) steps[nodeId].answers = answersByFile(files, byNode);
    else steps[nodeId].answer = other.answer;
  }
  return steps;
}

/**
 * An Agent step's answer about each file, by the address of every file it reaches: the
 * file the agent was asked about, and each file made from it later on (traced to the
 * same upload). A file traced to two answered files gets neither.
 */
function answersByFile(
  files: Doc<"runSteps">[],
  byNode: Map<string, Doc<"runSteps">>,
): Record<string, unknown> {
  const known = new Map<string, Item>();
  for (const other of byNode.values()) {
    for (const item of (other.items ?? []) as Item[]) known.set(item.url, item);
  }
  const sourceOf = (url: string) => known.get(url)?.source ?? url;
  const answers: Record<string, unknown> = {};
  const bySource = new Map<string, unknown>();
  const shared = new Set<string>();
  for (const file of files) {
    if (file.status !== "done" || !file.agentFile) continue;
    answers[file.agentFile] = file.answer;
    const source = sourceOf(file.agentFile);
    if (bySource.has(source)) shared.add(source);
    bySource.set(source, file.answer);
  }
  for (const url of known.keys()) {
    const source = sourceOf(url);
    if (Object.hasOwn(answers, url) || shared.has(source) || !bySource.has(source)) continue;
    answers[url] = bySource.get(source);
  }
  return answers;
}

/**
 * A step's settings as its jobs get them: the team's logo, colour, font and music fill
 * whatever the step leaves empty, the name of the file that started the run fills a title
 * left empty, and anything it must switch on for a later step that is waiting is on.
 */
export async function stepSettings(
  ctx: MutationCtx,
  run: Doc<"runs">,
  node: AutomationNode,
): Promise<Record<string, unknown>> {
  const nodeType = nodeTypeOf(node);
  return {
    ...(nodeType
      ? withStart(
          nodeType,
          withBrand(nodeType, node.input, await brandOfRun(ctx, run)),
          (run.trigger ?? {}) as Record<string, unknown>,
        )
      : node.input),
    ...settingsForLaterSteps(node, run.nodes as AutomationNode[], run.edges as AutomationEdge[]),
  };
}
