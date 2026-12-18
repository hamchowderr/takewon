// Creates a run: its own copy of the automation's steps, and who and what it is for.
import { mustWaitForSlot } from "./runLimit";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { withEditStyles } from "./editStyles";
import { refusalFor } from "./access";
import { type Advance } from "./runSteps";
import { workflowRunGraph } from "./workflows";
import {
  branchToRun,
  pendingStep,
  type RunOptions,
  type RunPlan,
  type RunRequest,
  runRecord,
  type TriggerKind,
} from "./runRecord";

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
  const request: RunRequest = { automation, triggerKind, trigger, startedBy, options };
  const planned = await planRun(ctx, request);
  if (!planned.ok) return planned;
  const { plan } = planned;
  const runId = await ctx.db.insert("runs", runRecord(request, plan));
  await insertSteps(ctx, runId, request, plan.nodes);
  // An automation that runs only a few at a time keeps this one waiting for its turn.
  if (await mustWaitForSlot(ctx, automation, runId, options.test !== undefined)) {
    await ctx.db.patch(runId, { status: "waiting", heldForSlot: true });
    return { ok: true, runId };
  }
  await advance(ctx, runId);
  return { ok: true, runId };
}

/** Works out the run's steps and who and what it is for, or why it cannot start. */
async function planRun(
  ctx: MutationCtx,
  request: RunRequest,
): Promise<{ ok: true; plan: RunPlan } | { ok: false; message: string }> {
  const { automation, options } = request;
  const branch = branchToRun(automation, options);
  if (!branch.ok) return branch;
  // A team whose free trial is over, or that the operator blocked, keeps everything, but
  // nothing new runs.
  const refusal = await refusalFor(ctx, automation.organizationId, request.startedBy);
  if (refusal) return { ok: false, message: refusal.message };
  // A project's client wins over the automation's own, so the run is for the right client.
  const clientId = options.project ? options.project.clientId : automation.clientId;
  // A workflow's review, when the automation is part of one, is added to the run's steps.
  const workflowGraph = await workflowRunGraph(
    ctx,
    automation,
    branch.nodes,
    branch.edges,
    options.test !== undefined,
  );
  const uploadId = await uploadOfRun(ctx, request.trigger, options.parent?.runId);
  // An Edit In A Style step's style fills the steps after it, in the run's own copy.
  const styled = await withEditStyles(
    ctx,
    automation.organizationId,
    clientId,
    workflowGraph.nodes,
    workflowGraph.edges,
    uploadId ? ((await ctx.db.get(uploadId))?.editStyle ?? null) : null,
  );
  const brandUserId = clientId
    ? null
    : await brandUserOfRun(ctx, automation, uploadId, options.parent?.runId);
  return {
    ok: true,
    plan: {
      triggerId: branch.triggerId,
      nodes: styled.nodes,
      edges: workflowGraph.edges,
      workflowId: workflowGraph.workflowId,
      clientId,
      uploadId,
      brandUserId,
      editStyles: styled.used,
    },
  };
}

/** Adds the run's steps: those of a past run a test is from as they were, the rest new. */
async function insertSteps(
  ctx: MutationCtx,
  runId: Id<"runs">,
  request: RunRequest,
  nodes: RunPlan["nodes"],
) {
  const copied = new Map((request.options.from?.steps ?? []).map((step) => [step.nodeId, step]));
  for (const node of nodes) {
    const done = copied.get(node.id);
    await ctx.db.insert(
      "runSteps",
      done
        ? copiedStep(done, runId)
        : pendingStep(runId, request.automation.organizationId, node.id),
    );
  }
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
