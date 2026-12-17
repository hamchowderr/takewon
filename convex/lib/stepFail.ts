// Ending a step without its work: failed, or passed over with everything after it.
import {
  type AutomationEdge,
  type AutomationNode,
  downstreamOf,
  failsOver,
} from "@takewon/automation-core";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { incomingFiles } from "./stepFiles";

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
