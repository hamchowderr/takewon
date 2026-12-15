// Background work a run step starts in the dashboard itself: reading a transcript in,
// asking the agent, picking moments, matching b-roll. It runs as an action, and if the
// action breaks before it reports back (the backend was too busy to save, the server
// restarted), nothing would ever move the step on: it said "Running" until the hourly
// stuck-step check ended it (stuck.ts). Going through the stage pool, work that is safe to
// do again is tried again, and whatever still fails ends its step at once with a clear
// error, so the run finishes and the team can pick it up where it stopped.
import { vOnCompleteArgs } from "@convex-dev/workpool";
import type { FunctionReference } from "convex/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { stagePool } from "./lib/pools";
import { advance } from "./lib/runner";
import { failStep } from "./lib/runNodes";

export const STAGE_ERROR =
  "This step stopped before it finished, so it was ended. Pick the run up where it stopped to try it again.";

type StageArgs = { runStepId: Id<"runSteps">; live?: boolean };

/**
 * Starts a step's background work. `retry`: the work only reads and saves what it is
 * missing and checks the step is still waiting for it, so running it again is safe.
 */
export async function startStageWork(
  ctx: MutationCtx,
  work: FunctionReference<"action", "internal", StageArgs>,
  args: StageArgs,
  retry: boolean,
): Promise<void> {
  const step = await ctx.db.get(args.runStepId);
  await stagePool.enqueueAction(ctx, work, args, {
    retry,
    onComplete: internal.stages.ended,
    context: {
      runStepId: args.runStepId,
      stage: step?.stage ?? null,
      retries: step?.retries ?? 0,
    },
  });
}

/**
 * When the work is over. Work that reported back has already moved its step on. Work that
 * broke ends its step, unless the step has moved on since (finished, retried, booked a
 * try of its own, or reached another stage).
 */
export const ended = internalMutation({
  args: vOnCompleteArgs(
    v.object({
      runStepId: v.id("runSteps"),
      stage: v.union(v.string(), v.null()),
      retries: v.number(),
    }),
  ),
  handler: async (ctx, { context, result }) => {
    if (result.kind === "success") return;
    const step = await ctx.db.get(context.runStepId);
    if (
      !step ||
      step.status !== "running" ||
      step.retryAt !== undefined ||
      (step.stage ?? null) !== context.stage ||
      (step.retries ?? 0) !== context.retries
    ) {
      return;
    }
    const run = await ctx.db.get(step.runId);
    if (!run || (run.status !== "running" && run.status !== "waiting")) return;
    console.error("A step's background work broke", {
      runStepId: step._id,
      stage: context.stage,
      error: result.kind === "failed" ? result.error : "canceled",
    });
    const steps = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .take(200);
    await failStep(
      ctx,
      run,
      step,
      new Map(steps.map((other) => [other.nodeId, other])),
      STAGE_ERROR,
    );
    await advance(ctx, run._id);
  },
});
