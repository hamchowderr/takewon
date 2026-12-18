import { type AutomationDraft, FAILURE_WAY, type startsByTrigger } from "@takewon/automation-core";
import type { Edge } from "@xyflow/react";

import type { FlowNode, StepFlowNode, TriggerFlowNode } from "./flow-nodes";
import { flowEdge, lastNodeIds, openWaysOf, triggerEdges } from "./flow-layout";
import type { useLiveRun } from "./live-run";

type Starts = ReturnType<typeof startsByTrigger>;
type RunningSteps = ReturnType<typeof useLiveRun>["steps"];

/** A trigger that starts nothing while others do is shown as idle. */
function triggerShown(node: TriggerFlowNode, starts: Starts): TriggerFlowNode {
  const idle = starts.size > 1 && (starts.get(node.id)?.length ?? 0) === 0;
  return idle === Boolean(node.data.idle) ? node : { ...node, data: { ...node.data, idle } };
}

/**
 * A step's "if it fails" way: "used" when a line already leaves by it, "offered" while the
 * step is chosen, otherwise not shown.
 */
export function failWayOf(
  draft: Pick<AutomationDraft, "edges">,
  node: { id: string; selected?: boolean },
): "used" | "offered" | undefined {
  if (draft.edges.some((edge) => edge.source === node.id && edge.branch === FAILURE_WAY)) {
    return "used";
  }
  return node.selected ? "offered" : undefined;
}

/**
 * The canvas's steps as shown: each step nothing follows offers a "+" to carry on from it,
 * and so does each way out of an If that nothing hangs off yet.
 */
export function shownNodesOf({
  nodes,
  stepNodes,
  edges,
  draft,
  runningSteps,
  starts,
}: {
  nodes: FlowNode[];
  stepNodes: StepFlowNode[];
  edges: Edge[];
  draft: AutomationDraft;
  runningSteps: RunningSteps;
  starts: Starts;
}) {
  const last = lastNodeIds(
    stepNodes.map((node) => node.id),
    edges,
  );
  const open = openWaysOf(draft.nodes, draft.edges);
  return nodes.map((node) => {
    if (node.type === "trigger") return triggerShown(node, starts);
    if (node.type !== "step") return node;
    // While a run goes, each step it has reached shows how it is doing.
    const now = runningSteps.get(node.id);
    return {
      ...node,
      data: {
        ...node.data,
        last: last.has(node.id),
        openWays: open.get(node.id),
        status: now?.status,
        jobCount: now?.jobCount,
        note: now?.note,
        failWay: failWayOf(draft, node),
      },
    };
  });
}

/** The canvas's lines as shown: each trigger's lines, then the lines between steps. */
export function shownEdgesOf({
  stepNodes,
  edges,
  runningSteps,
  starts,
  chosenStarts,
}: {
  stepNodes: StepFlowNode[];
  edges: Edge[];
  runningSteps: RunningSteps;
  starts: Starts;
  chosenStarts: Set<string>;
}) {
  return [
    ...triggerEdges(
      stepNodes.map((node) => node.id),
      edges,
      starts.size > 1 ? starts : undefined,
    )
      // A trigger's line follows what it starts: it is not dragged to another step.
      .map((edge) => ({ ...edge, reconnectable: false }))
      .map((edge) => (chosenStarts.has(edge.id) ? { ...edge, selected: true } : edge)),
    ...edges.map((edge) => ({
      ...flowEdge(edge),
      // The line into the step a run is on moves.
      animated: runningSteps.get(edge.target)?.status === "running",
    })),
  ];
}
