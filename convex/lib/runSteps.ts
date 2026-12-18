import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** Moves a run on (runner.ts advance), handed to code that runner.ts itself calls. */
export type Advance = (ctx: MutationCtx, runId: Id<"runs">) => Promise<void>;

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

/**
 * A step still running at `stage`, with its run; null once either has moved on. With
 * `live` (the default) the run must also still be running or waiting.
 */
export async function stepAt(
  ctx: Pick<QueryCtx, "db">,
  runStepId: Id<"runSteps">,
  stage: string,
  { live = true }: { live?: boolean } = {},
): Promise<{ step: Doc<"runSteps">; run: Doc<"runs"> } | null> {
  const step = await ctx.db.get(runStepId);
  if (!step || step.status !== "running" || step.stage !== stage) return null;
  const run = await ctx.db.get(step.runId);
  if (!run) return null;
  if (live && run.status !== "running" && run.status !== "waiting") return null;
  return { step, run };
}
