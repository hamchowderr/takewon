import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** A run's steps by the node each runs, the way the runner looks them up. */
export async function stepsByNode(
  ctx: QueryCtx,
  runId: Id<"runs">,
): Promise<Map<string, Doc<"runSteps">>> {
  const steps = await ctx.db
    .query("runSteps")
    .withIndex("by_run", (q) => q.eq("runId", runId))
    .take(200);
  return new Map(steps.map((other) => [other.nodeId, other]));
}
