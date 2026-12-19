// Starts a step's background work through the stage pool; convex/automations/stages.ts ends a step
// whose work broke.
import type { FunctionReference } from "convex/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { stagePool } from "./pools";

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
    onComplete: internal.automations.stages.ended,
    context: {
      runStepId: args.runStepId,
      stage: step?.stage ?? null,
      retries: step?.retries ?? 0,
    },
  });
}
