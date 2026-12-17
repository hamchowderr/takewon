// Creates a run: its own copy of the automation's steps, and who and what it is for.
import { branchOf, FIRST_TRIGGER, graphProblem, withDownloadLinks } from "@takewon/automation-core";
import { mustWaitForSlot } from "./runLimit";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { withEditStyles } from "./editStyles";
import { refusalFor } from "./access";
import { type Advance } from "./runSteps";
import { workflowRunGraph } from "./workflows";

export type TriggerKind = Doc<"runs">["triggerKind"];

/** How a run is started besides its trigger: see startRunWith. */
export type RunOptions = {
  test?: string;
  /**
   * Which trigger started it, when the automation has more than one: the run only does
   * the steps that trigger starts. The first trigger when left out.
   */
  triggerId?: string;
  /** The run that started this one, and the step that waits for it when one does. */
  parent?: { runId: Id<"runs">; runStepId?: Id<"runSteps">; chain: Id<"automations">[] };
  /** The project it works for: its finished files fill the project's empty slots. */
  project?: {
    projectId: Id<"projects">;
    deliverableId?: Id<"deliverables">;
    clientId?: Id<"clients">;
  };
  /** Where the run's end is reported, for a webhook call that asked. */
  callbackUrl?: string;
  /**
   * For a test from a past run: that run, and its finished steps before the tested one.
   * They go into the test as they were, so the tested step reads their files and answers.
   */
  from?: { runId: Id<"runs">; steps: Doc<"runSteps">[] };
};

/**
 * The upload a run works on: the trigger's `upload_id` when it names one of the uploads,
 * or else the upload of the run it follows, so a follow-on counts as run on that file too.
 */
export async function uploadOfRun(
  ctx: MutationCtx,
  trigger: Record<string, unknown>,
  parentRunId: Id<"runs"> | undefined,
): Promise<Id<"uploads"> | null> {
  const named =
    typeof trigger.upload_id === "string" ? ctx.db.normalizeId("uploads", trigger.upload_id) : null;
  if (named) return named;
  if (!parentRunId) return null;
  return (await ctx.db.get(parentRunId))?.uploadId ?? null;
}

/**
 * Whose own kit a run that is not for a client uses ("Brand: Me"): the person of the run
 * that started it, else the person who sent its file with "Brand: Me" picked, else the
 * automation's own pick. Null for the team's kit.
 */
async function brandUserOfRun(
  ctx: MutationCtx,
  automation: Doc<"automations">,
  uploadId: Id<"uploads"> | null,
  parentRunId: Id<"runs"> | undefined,
): Promise<string | null> {
  const parent = parentRunId ? await ctx.db.get(parentRunId) : null;
  if (parent?.brandUserId) return parent.brandUserId;
  const upload = uploadId ? await ctx.db.get(uploadId) : null;
  return upload?.brandUserId ?? automation.brandUserId ?? null;
}

/**
 * Starts a run of an automation: copies its steps into the run, then moves it on with
 * `advance`, which starts every step that has nothing upstream. Returns the run id, or a
 * reason it could not start. Called as startRun (runStart.ts), and with advance handed
 * in by code that advance itself reaches, such as a run that starts another.
 */
export async function startRunWith(
  advance: Advance,
  ctx: MutationCtx,
  automation: Doc<"automations">,
  triggerKind: TriggerKind,
  trigger: Record<string, unknown>,
  startedBy: string | null,
  options: RunOptions = {},
): Promise<{ ok: true; runId: Id<"runs"> } | { ok: false; message: string }> {
  const problem = graphProblem(automation.nodes, automation.edges);
  if (problem) return { ok: false, message: problem };
  // A test runs exactly the step it was given; any other run only its trigger's branch.
  const triggerId = options.triggerId ?? FIRST_TRIGGER;
  const { nodes, edges } = options.test
    ? { nodes: automation.nodes, edges: automation.edges }
    : branchOf(automation, triggerId);
  if (nodes.length === 0) {
    return { ok: false, message: "That trigger is not connected to any steps yet." };
  }
  // A team whose free trial is over, or that the operator blocked, keeps everything, but
  // nothing new runs.
  const refusal = await refusalFor(ctx, automation.organizationId, startedBy);
  if (refusal) return { ok: false, message: refusal.message };
  const { parent, project } = options;
  // A project's client wins over the automation's own, so the run is for the right client.
  const clientId = project ? project.clientId : automation.clientId;
  // A workflow's review, when the automation is part of one, is added to the run's steps.
  const workflowGraph = await workflowRunGraph(
    ctx,
    automation,
    nodes,
    edges,
    options.test !== undefined,
  );
  const uploadId = await uploadOfRun(ctx, trigger, parent?.runId);
  // An Edit In A Style step's style fills the steps after it, in the run's own copy.
  const styled = await withEditStyles(
    ctx,
    automation.organizationId,
    clientId,
    workflowGraph.nodes,
    workflowGraph.edges,
    uploadId ? ((await ctx.db.get(uploadId))?.editStyle ?? null) : null,
  );
  const graph = { ...workflowGraph, nodes: styled.nodes };
  const brandUserId = clientId
    ? null
    : await brandUserOfRun(ctx, automation, uploadId, parent?.runId);

  const runId = await ctx.db.insert("runs", {
    organizationId: automation.organizationId,
    automationId: automation._id,
    automationName: automation.name,
    status: "running",
    triggerKind,
    ...(triggerId !== FIRST_TRIGGER ? { triggerId } : {}),
    // A Drive or Dropbox share link the trigger handed over becomes its download link,
    // so every step, and the run page, works with the file itself.
    trigger: withDownloadLinks(trigger),
    nodes: graph.nodes,
    edges: graph.edges,
    error: null,
    startedBy,
    finishedAt: null,
    ...(options.test ? { test: options.test } : {}),
    ...(options.from ? { testFrom: options.from.runId } : {}),
    ...(clientId ? { clientId } : {}),
    ...(brandUserId ? { brandUserId } : {}),
    ...(graph.workflowId ? { workflowId: graph.workflowId } : {}),
    ...(options.callbackUrl ? { callbackUrl: options.callbackUrl } : {}),
    ...(uploadId ? { uploadId } : {}),
    ...(styled.used.length > 0 ? { editStyles: styled.used } : {}),
    ...(project
      ? {
          projectId: project.projectId,
          ...(project.deliverableId ? { deliverableId: project.deliverableId } : {}),
        }
      : {}),
    ...(parent
      ? {
          parentRunId: parent.runId,
          ...(parent.runStepId ? { parentRunStepId: parent.runStepId } : {}),
          chain: [...parent.chain, automation._id],
        }
      : {}),
  });
  const copied = new Map((options.from?.steps ?? []).map((step) => [step.nodeId, step]));
  for (const node of graph.nodes) {
    const done = copied.get(node.id);
    if (done) {
      await ctx.db.insert("runSteps", copiedStep(done, runId));
      continue;
    }
    await ctx.db.insert("runSteps", {
      runId,
      organizationId: automation.organizationId,
      nodeId: node.id,
      status: "pending",
      jobIds: [],
      outputs: [],
      error: null,
      startedAt: null,
      finishedAt: null,
    });
  }
  // An automation that runs only a few at a time keeps this one waiting for its turn.
  if (await mustWaitForSlot(ctx, automation, runId, options.test !== undefined)) {
    await ctx.db.patch(runId, { status: "waiting", heldForSlot: true });
    return { ok: true, runId };
  }
  await advance(ctx, runId);
  return { ok: true, runId };
}

/**
 * A finished step of a past run, as a step of a test from it: what it made and answered,
 * without what belongs to its own run (its spend, its waits and the run it started).
 */
function copiedStep(step: Doc<"runSteps">, runId: Id<"runs">) {
  const kept = { ...step, runId } as Partial<Doc<"runSteps">>;
  for (const key of LEFT_BEHIND) delete kept[key];
  return kept as Omit<Doc<"runSteps">, "_id" | "_creationTime">;
}

const LEFT_BEHIND = [
  "_id",
  "_creationTime",
  "aiSpent",
  "aiHeld",
  "agentPause",
  "resumeAt",
  "retryAt",
  "childRunId",
] as const;
