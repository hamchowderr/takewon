import {
  explainFailure,
  approvalLimitMs,
  approvalSettings,
  askedToDecide,
  burnRequest,
  captionVideoOf,
  hasKnownWords,
  withoutKnownWords,
  type AutomationEdge,
  type AutomationNode,
  limitWords,
  failsOver,
  type FileDetails,
  type NodeStatus,
  nodeTypeOf,
  passedOverNodes,
  readFileDetails,
  readyNodes,
  retryDelayMs,
  retryLimit,
  shouldRetry,
  type Taken,
} from "@takewon/automation-core";
import { isFileStep, tendFileSteps } from "./agentFiles";
import { recordItems } from "./items";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { notify } from "./alerts";
import { runEnded, startingFiles } from "./chain";
import { finishedFiles } from "./exports";
import { collectUrls } from "./outputs";
import { fillProjectSlots } from "./projects";
import { enqueueJob, pump } from "./queue";
import { openReviewForApproval } from "./reviews";
import { startStageWork } from "../stages";
import { failStep, startNode } from "./runNodes";
import { enqueueAll, startToolkitStep } from "./runToolkitStep";
import { stepsByNode } from "./runSteps";

// One step may fan out over this many incoming files at most.
export const MAX_JOBS_PER_STEP = 100;

export type TriggerKind = Doc<"runs">["triggerKind"];

/** The files that started the run: the trigger's file, or all of those another run handed it. */
export const triggerFiles = startingFiles;

// A pause must last this long, and be this quiet, to count as a place to cut.
export const PAUSE_SECONDS = 0.4;
export const PAUSE_NOISE = "-30dB";
// One "clips" step takes this many videos at most.
export const MAX_VIDEOS_PER_CLIPS_STEP = 10;

export type ClipsPlan = NonNullable<Doc<"runSteps">["plan"]>;

/**
 * Moves a run on: starts every step whose upstream steps are done, and closes the run
 * when nothing is left to do. Safe to call at any time; it only acts on what is ready.
 */
export async function advance(ctx: MutationCtx, runId: Id<"runs">): Promise<void> {
  const run = await ctx.db.get(runId);
  if (!run || (run.status !== "running" && run.status !== "waiting")) return;
  // A run waiting for its turn starts only when startWaitingRuns lets it.
  if (run.heldForSlot) return;
  const nodes = run.nodes as AutomationNode[];
  const edges = run.edges as AutomationEdge[];

  // Starting a step can fail it at once (a missing file, a bad setting), which changes
  // what else is ready, so re-read until a pass starts nothing.
  for (let pass = 0; pass <= nodes.length * 2; pass++) {
    const all = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", runId))
      .take(400);
    // An Agent step working once per file starts its files a few at a time and ends once
    // they all have; the rest of the run sees only the Agent step itself.
    if (await tendFileSteps(ctx, run, all)) continue;
    const steps = all.filter((step) => !isFileStep(step));
    const byNode = new Map(steps.map((step) => [step.nodeId, step]));
    // Finished steps write down where their files came from before anything reads them.
    await recordItems(ctx, run, byNode);
    const status = Object.fromEntries(steps.map((step) => [step.nodeId, step.status])) as Record<
      string,
      NodeStatus
    >;
    const taken = takenWays(steps);

    // Steps behind a way no file went are passed over, which can pass over more behind them.
    const passedOver = passedOverNodes(nodes, edges, status, taken);
    if (passedOver.length > 0) {
      for (const node of passedOver) {
        await ctx.db.patch(byNode.get(node.id)!._id, { status: "skipped", finishedAt: Date.now() });
      }
      continue;
    }

    const ready = readyNodes(nodes, edges, status, taken);
    if (ready.length === 0) {
      const open = steps.filter((step) =>
        ["pending", "running", "waiting_approval"].includes(step.status),
      );
      if (open.length === 0) await finishRun(ctx, run, steps, edges);
      else await markWorking(ctx, run, open, all);
      break;
    }
    for (const node of ready) {
      const fresh = await ctx.db.get(byNode.get(node.id)!._id);
      if (fresh?.status === "pending") await startNode(ctx, run, node, fresh, byNode);
    }
  }
  await pump(ctx, run.organizationId);
}

/** The ways out each finished If used. A way that got no files leads nowhere this run. */
function takenWays(steps: Doc<"runSteps">[]): Taken {
  return Object.fromEntries(
    steps.flatMap((step) =>
      step.branches
        ? [[step.nodeId, Object.keys(step.branches).filter((way) => step.branches![way].length)]]
        : [],
    ),
  );
}

/**
 * Closes a run that has nothing left to do: done, or failed when a step failed with no
 * way for when it fails. Then everything that follows a run's end happens.
 */
async function finishRun(
  ctx: MutationCtx,
  run: Doc<"runs">,
  steps: Doc<"runSteps">[],
  edges: AutomationEdge[],
): Promise<void> {
  // A step that failed with a way for when it fails was dealt with; the run is fine.
  const failed = steps.find((step) => step.status === "failed" && !failsOver(step.nodeId, edges));
  // A failed run where another branch got to its end still made something worth
  // keeping, such as the YouTube Shorts clips when the TikTok ones failed.
  const partly = failed !== undefined && finishedFiles(run, steps).length > 0;
  await ctx.db.patch(run._id, {
    status: failed ? "failed" : "done",
    error: failed?.error ?? null,
    finishedAt: Date.now(),
    ...(partly ? { partly: true } : {}),
    // Its files are copied next; a sweep starts that again if it never ends.
    ...(!failed || partly ? { keepPending: true, keepTriedAt: Date.now() } : {}),
  });
  // A step waiting on this run moves on, and automations that follow it start.
  await runEnded(ctx, run, failed ? "failed" : "done", failed?.error ?? null);
  // A run for a project puts its finished files in the project's empty slots.
  if (!failed && run.projectId && !run.test) await fillProjectSlots(ctx, run);
  // Its finished files go into the team's folder, so they show in Files.
  if (!failed || partly)
    await ctx.scheduler.runAfter(0, internal.files.keepFinished, { runId: run._id });
  // A person who rejects at an approval step already knows, one that ran out of time has
  // its own alert, and a step with a way for when it fails was dealt with; anything else
  // that ends a run is something the team should hear about.
  const broken = steps.find(
    (step) =>
      step.status === "failed" &&
      !step.decidedBy &&
      !step.decidedAutomatically &&
      // Check Footage already told the team what was wrong.
      !step.footage?.stopped &&
      !failsOver(step.nodeId, edges),
  );
  if (broken && !run.test) await alertTeam(ctx, run, broken, partly);
}

/**
 * A run with steps still open is running while one of them is at work, and waiting
 * otherwise. An Agent step working on its files is waiting when none of them is going on.
 */
async function markWorking(
  ctx: MutationCtx,
  run: Doc<"runs">,
  open: Doc<"runSteps">[],
  all: Doc<"runSteps">[],
): Promise<void> {
  const filesGoingOn = (step: Doc<"runSteps">) =>
    all.some(
      (one) =>
        one.parentStepId === step._id && (one.status === "running" || one.status === "pending"),
    );
  const working = open.some(
    (step) => step.status === "running" && !(step.stage === "files" && !filesGoingOn(step)),
  );
  const next = working ? "running" : "waiting";
  if (run.status !== next) await ctx.db.patch(run._id, { status: next });
}

/**
 * Pauses the run at an approval step: opens a review room with the files, tells the
 * people asked to decide (in the bell and by email), and books the time limit if it has
 * one.
 */
export async function startApproval(
  ctx: MutationCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  step: Doc<"runSteps">,
  files: string[],
) {
  const now = Date.now();
  const { reviewers, limit, whenTimeUp } = approvalSettings(node.input);
  const limitMs = approvalLimitMs(node.input);
  const decideBy = limitMs === null ? undefined : now + limitMs;
  await ctx.db.patch(step._id, {
    status: "waiting_approval",
    startedAt: now,
    reviewers,
    decideBy,
  });
  if (decideBy !== undefined) {
    await ctx.scheduler.runAt(decideBy, internal.runs.approvalTimeUp, { runStepId: step._id });
  }
  await openReviewForApproval(ctx, run, step, files);

  const team = await ctx.runQuery(components.betterAuth.members.contactsFor, {
    organizationId: run.organizationId,
  });
  const named = askedToDecide(reviewers, team.members);
  // With nobody named, or nobody named still on the team, the whole team is asked.
  const everyone = !team.members.some((member) => reviewers.includes(member.userId));
  await notify(ctx, {
    organizationId: run.organizationId,
    kind: "approval_waiting",
    recipients: everyone ? undefined : named.map((member) => member.userId),
    runStepId: step._id,
    runId: run._id,
    automationId: run.automationId,
    automationName: run.automationName,
    stepName: node.label ?? nodeTypeOf(node)?.title,
    message: limit
      ? `If nobody decides within ${limitWords(limit)}, it is ${whenTimeUp === "approve" ? "approved" : "rejected"} by itself.`
      : "It waits until someone approves or rejects it.",
    retries: 0,
  });
}

/**
 * Tells the team a run has failed. Every member sees it under the bell until they open
 * it, and gets an email when email is set up.
 */
async function alertTeam(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  partly = false,
) {
  const node = (run.nodes as AutomationNode[]).find((candidate) => candidate.id === step.nodeId);
  await notify(ctx, {
    organizationId: run.organizationId,
    kind: "run_failed",
    runId: run._id,
    automationId: run.automationId,
    automationName: run.automationName,
    stepName: node ? (node.label ?? nodeTypeOf(node)?.title) : undefined,
    // In plain words: the bell, email and Slack are read by people, not developers. The
    // run keeps the full text for "Show details".
    message: partly
      ? `${explainFailure(step.error).reason} The rest of the run finished, and what it made is in Files.`
      : explainFailure(step.error).reason,
    retries: step.retries ?? 0,
  });
}

/** How many times a failed step tries again for this team. */
export async function retriesFor(ctx: QueryCtx, organizationId: string): Promise<number> {
  const settings = await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
  return retryLimit(settings?.stepRetries);
}

/** The most failed tries a step keeps in its log. */
const MAX_TRIES_KEPT = 20;

/** A step's log of failed tries with one more on the end. */
function withTry(step: Doc<"runSteps">, error: string): { at: number; error: string }[] {
  return [...(step.tries ?? []), { at: Date.now(), error }].slice(-MAX_TRIES_KEPT);
}

/**
 * Books another try for a step whose jobs failed, after a wait that grows with each
 * try. Returns false when the step has no tries left or the failure is one another try
 * cannot fix; the caller then fails the step.
 */
export async function bookRetry(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  failures: Doc<"jobs">[],
): Promise<boolean> {
  const used = step.retries ?? 0;
  if (!shouldRetry(used, await retriesFor(ctx, run.organizationId), failures)) return false;
  const retry = used + 1;
  const delay = retryDelayMs(retry);
  const error = failures[0].error ?? "The step failed.";
  await ctx.db.patch(step._id, {
    retries: retry,
    retryAt: Date.now() + delay,
    retryError: error,
    tries: withTry(step, error),
  });
  await ctx.db.patch(run._id, { retries: (run.retries ?? 0) + 1 });
  await ctx.scheduler.runAfter(delay, internal.runs.retryStep, { runStepId: step._id, retry });
  return true;
}

/**
 * Books another try for a step whose asking of the agent failed in a way that may pass
 * (the model was busy, the agent server could not be reached), on the same waits and
 * count as a toolkit job. `ask` is the part of the step to do again. Returns false when
 * the step has no tries left, and the caller then fails it.
 */
export async function bookAgentRetry(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  error: string,
  ask: AgentAsk,
): Promise<boolean> {
  const used = step.retries ?? 0;
  if (used >= (await retriesFor(ctx, run.organizationId))) return false;
  const retry = used + 1;
  const delay = retryDelayMs(retry);
  await ctx.db.patch(step._id, {
    retries: retry,
    retryAt: Date.now() + delay,
    retryError: error,
    tries: withTry(step, error),
  });
  await ctx.db.patch(run._id, { retries: (run.retries ?? 0) + 1 });
  await ctx.scheduler.runAfter(delay, internal.runs.retryAgentStep, {
    runStepId: step._id,
    retry,
    ask,
  });
  return true;
}

/** The parts of a step that ask the agent, which can be tried again on their own. */
export type AgentAsk = "pick" | "match" | "choose" | "agent";

/** Runs a booked try of asking the agent. Does nothing if the run was stopped meanwhile. */
export async function retryAgentStepNow(
  ctx: MutationCtx,
  runStepId: Id<"runSteps">,
  retry: number,
  ask: AgentAsk,
): Promise<void> {
  const step = await ctx.db.get(runStepId);
  if (!step || step.status !== "running" || step.retryAt === undefined || step.retries !== retry) {
    return;
  }
  const run = await ctx.db.get(step.runId);
  if (!run || (run.status !== "running" && run.status !== "waiting")) return;
  await ctx.db.patch(step._id, { retryAt: undefined });
  if (ask === "pick") {
    await startStageWork(ctx, internal.moments.pick, { runStepId, live: true }, false);
  } else if (ask === "agent") {
    await startStageWork(ctx, internal.agentStep.run, { runStepId }, false);
  } else if (ask === "match") {
    await startStageWork(ctx, internal.broll.match, { runStepId }, false);
  } else {
    await startStageWork(ctx, internal.broll.choose, { runStepId }, false);
  }
}

/**
 * Runs a booked try: sends each job that failed again, exactly as it was, and leaves
 * the ones that worked alone. Does nothing if the run was stopped in the meantime.
 */
export async function retryStepNow(
  ctx: MutationCtx,
  runStepId: Id<"runSteps">,
  retry: number,
): Promise<void> {
  const step = await ctx.db.get(runStepId);
  if (!step || step.status !== "running" || step.retryAt === undefined || step.retries !== retry) {
    return;
  }
  const run = await ctx.db.get(step.runId);
  if (!run || (run.status !== "running" && run.status !== "waiting")) return;

  // The new job takes the old one's place, so the order the step relies on is kept.
  const jobIds = [...step.jobIds];
  const added: Id<"jobs">[] = [];
  let problem: string | null = null;
  for (let i = 0; i < jobIds.length && problem === null; i++) {
    const job = await ctx.db.get(jobIds[i]);
    if (!job || job.status !== "failed") continue;
    const queued = await enqueueJob(ctx, {
      organizationId: run.organizationId,
      stepId: job.stepId,
      input: job.input,
      createdBy: job.createdBy,
      runStepId: step._id,
    });
    if (queued.ok) {
      jobIds[i] = queued.jobId;
      added.push(queued.jobId);
    } else problem = queued.message;
  }
  if (problem !== null) {
    for (const jobId of added) await ctx.db.delete(jobId);
    const byNode = await stepsByNode(ctx, run._id);
    await failStep(ctx, run, step, byNode, problem);
    await advance(ctx, run._id);
    return;
  }
  await ctx.db.patch(step._id, { jobIds, retryAt: undefined });
  await pump(ctx, run.organizationId);
}

/** A caption job's look settings, kept for drawing its caption file (plain values only). */
export function lookOf(settings: unknown): Record<string, string | number | boolean> {
  if (typeof settings !== "object" || settings === null || Array.isArray(settings)) return {};
  return Object.fromEntries(
    Object.entries(settings).filter(
      (entry): entry is [string, string | number | boolean] =>
        ["string", "number", "boolean"].includes(typeof entry[1]) &&
        (typeof entry[1] !== "number" || Number.isFinite(entry[1])),
    ),
  );
}

/** A caption step's videos have been read: queue its caption jobs with the style for each. */
export async function finishSizes(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  jobs: Doc<"jobs">[],
) {
  const byNode = await stepsByNode(ctx, run._id);
  const node = (run.nodes as AutomationNode[]).find((candidate) => candidate.id === step.nodeId);
  if (!node) return;
  // A video that could not be read is still captioned, with the toolkit's own look.
  const sizes = new Map<string, FileDetails | null>();
  for (const job of jobs) {
    const url = (job.input as { media_url?: string }).media_url;
    if (url) sizes.set(url, job.status === "done" ? readFileDetails(job.result) : null);
  }
  await startToolkitStep(ctx, run, node, step, byNode, sizes);
}

/**
 * Second stage of "Caption video": the timed words are in, so burn each caption file into
 * its video with one quick save. The step finishes with those saves' files.
 */
export async function burnCaptions(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  words: Doc<"jobs">[],
) {
  const byNode = await stepsByNode(ctx, run._id);
  const failed = words.find((job) => job.status === "failed");
  if (failed && words.some((job) => hasKnownWords(job.input))) {
    // A toolkit from before caption files could be made from known words refuses them.
    // It is asked again the old way, hearing each video itself.
    const again = await enqueueAll(
      ctx,
      run,
      step,
      words.map((job) => ({
        stepId: "media-generate-ass",
        input: withoutKnownWords(job.input as Record<string, unknown>),
      })),
    );
    if (!again.ok) {
      await failStep(ctx, run, step, byNode, again.message);
      return;
    }
    await ctx.db.patch(step._id, { stage: "listen", jobIds: again.jobIds });
    return;
  }
  if (failed) {
    await failStep(ctx, run, step, byNode, failed.error ?? "The captions could not be made.");
    return;
  }
  const wanted: { stepId: string; input: unknown }[] = [];
  for (const job of words) {
    const video = captionVideoOf({ video_url: (job.input as { media_url?: unknown }).media_url });
    const captions = job.outputs[0] ?? collectUrls(job.result)[0];
    if (!video || !captions) {
      await failStep(ctx, run, step, byNode, "The toolkit made no caption file for a video.");
      return;
    }
    wanted.push({ stepId: "ffmpeg-compose", input: burnRequest(video, captions) });
  }
  const queued = await enqueueAll(ctx, run, step, wanted);
  if (!queued.ok) {
    await failStep(ctx, run, step, byNode, queued.message);
    return;
  }
  await ctx.db.patch(step._id, { stage: "render", jobIds: queued.jobIds });
}

export function isEmptySetting(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}
