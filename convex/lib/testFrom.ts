import { type AutomationEdge, everythingBefore } from "@takewon/automation-core";

/**
 * The steps before `nodeId`, when a run finished every one of them (or passed it over),
 * or why that run cannot be used to test it.
 */
export function reachedBefore(
  automation: { edges: { source: string; target: string }[] },
  nodeId: string,
  steps: { nodeId: string; status: string }[],
): { ok: true; ids: string[] } | { ok: false; message: string } {
  const ids = everythingBefore(nodeId, automation.edges as AutomationEdge[]);
  if (ids.length === 0) {
    return { ok: false, message: "No step comes before this one. Test it on a file instead." };
  }
  const byNode = new Map(steps.map((step) => [step.nodeId, step.status]));
  const short = ids.some((id) => !["done", "skipped"].includes(byNode.get(id) ?? ""));
  if (short) return { ok: false, message: "That run did not finish the steps before this one." };
  return { ok: true, ids };
}
