/** Copying, duplicating and pasting steps. */

import { graphProblem, MAX_NODES, NODE_GAP } from "../graph";
import { type AutomationEdge, type AutomationNode } from "../graph";
import { FAILURE_WAY } from "../logic";

import { referencedSteps, stepsBefore, withoutReferencesTo } from "../wiring";
import {
  type AutomationDraft,
  type Operation,
  OperationError,
  type StepsOnClipboard,
  need,
  link,
  wayOut,
} from "./draft";
import { ROW_GAP, newNodeId } from "./layout";

/** The steps with these ids and the lines that join them to each other. */
export function copySteps(
  draft: { nodes: AutomationNode[]; edges: AutomationEdge[] },
  ids: string[],
): StepsOnClipboard {
  const chosen = new Set(ids);
  return {
    nodes: draft.nodes.filter((node) => chosen.has(node.id)),
    edges: draft.edges.filter((edge) => chosen.has(edge.source) && chosen.has(edge.target)),
  };
}

/**
 * Adds a copy of `clip` to the draft, with new ids. Settings that point at a copied step
 * point at its copy; settings that point at a step outside the copy are kept only when
 * that step runs before the copy (`before`), and otherwise go back to being filled in by
 * themselves. `feeds` gives the lines into each step with nothing before it in the copy.
 */
function pasteCopy(
  draft: AutomationDraft,
  clip: StepsOnClipboard,
  place: { x: number; y: number },
  before: Set<string>,
  feeds: (original: AutomationNode) => { source: string; branch?: string }[],
): { draft: AutomationDraft; ids: string[] } {
  if (clip.nodes.length === 0) throw new OperationError("There is nothing to paste.");
  if (draft.nodes.length + clip.nodes.length > MAX_NODES) {
    throw new OperationError(`An automation can have at most ${MAX_NODES} steps.`);
  }
  const renamed = new Map<string, string>();
  const taken: { id: string }[] = [...draft.nodes];
  for (const node of clip.nodes) {
    const id = newNodeId(taken, node.stepId ?? node.kind);
    renamed.set(node.id, id);
    taken.push({ id });
  }
  const left = Math.min(...clip.nodes.map((node) => node.position.x));
  const top = Math.min(...clip.nodes.map((node) => node.position.y));
  const outside = clip.nodes
    .flatMap((node) => referencedSteps(node.input))
    .filter((id) => !renamed.has(id) && !before.has(id));
  const copies: AutomationNode[] = clip.nodes.map((node) => {
    const kept = withoutReferencesTo(node.input, outside);
    const input = JSON.parse(
      JSON.stringify(kept).replace(/(\{\{\s*steps\.)([A-Za-z0-9_]+)\./g, (whole, start, id) =>
        renamed.has(id) ? `${start}${renamed.get(id)}.` : whole,
      ),
    ) as Record<string, unknown>;
    return {
      ...node,
      id: renamed.get(node.id)!,
      input,
      position: { x: place.x + node.position.x - left, y: place.y + node.position.y - top },
    };
  });
  const inside = clip.edges
    .filter((edge) => renamed.has(edge.source) && renamed.has(edge.target))
    .map((edge) => link(renamed.get(edge.source)!, renamed.get(edge.target)!, edge.branch));
  const into = clip.nodes
    .filter((node) => !clip.edges.some((edge) => edge.target === node.id))
    .flatMap((node) =>
      feeds(node).map((feed) => link(feed.source, renamed.get(node.id)!, feed.branch)),
    );
  const edges = [...draft.edges, ...inside, ...into];
  const nodes = [...draft.nodes, ...copies];
  const problem = graphProblem(nodes, edges);
  if (problem) throw new OperationError(problem);
  return { draft: { ...draft, nodes, edges }, ids: copies.map((node) => node.id) };
}

/** What a paste or duplicate adds, and the ids of the new steps, for selecting them. */
export function pasteSteps(
  draft: AutomationDraft,
  op: Extract<Operation, { op: "paste" | "duplicate" }>,
): { draft: AutomationDraft; ids: string[] } {
  const lowest = (nodes: AutomationNode[]) =>
    nodes.length ? Math.max(...nodes.map((node) => node.position.y)) : -ROW_GAP;
  if (op.op === "duplicate") {
    if (op.ids.length === 0) throw new OperationError("Choose the steps to duplicate.");
    const originals = op.ids.map((id) => need(draft, id));
    const clip = copySteps(draft, op.ids);
    const before = new Set(originals.flatMap((node) => stepsBefore(node.id, draft.edges).flat()));
    // The copy sits just below the steps it copies.
    const place = {
      x: Math.min(...originals.map((node) => node.position.x)),
      y: lowest(originals) + ROW_GAP,
    };
    return pasteCopy(draft, clip, place, before, (original) =>
      draft.edges
        .filter((edge) => edge.target === original.id && !op.ids.includes(edge.source))
        .map((edge) => ({ source: edge.source, branch: edge.branch })),
    );
  }
  const after = op.after ? need(draft, op.after) : undefined;
  if (!after) {
    if (op.branch !== undefined) throw new OperationError("A way out needs a step to leave from.");
    // Nothing to carry on from: below everything, starting from the start.
    return pasteCopy(
      draft,
      op.steps,
      { x: 0, y: lowest(draft.nodes) + ROW_GAP },
      new Set(),
      () => [],
    );
  }
  const branch = wayOut(draft, after, op.branch);
  const lift =
    branch === undefined
      ? 0
      : branch === FAILURE_WAY
        ? ROW_GAP
        : (branch === "no" ? 1 : -1) * (ROW_GAP / 2);
  const before = new Set([after.id, ...stepsBefore(after.id, draft.edges).flat()]);
  // Steps already hanging off that way: the copy goes below them.
  const beside = draft.edges
    .filter((edge) => edge.source === after.id && edge.branch === branch)
    .map((edge) => need(draft, edge.target));
  const place = {
    x: after.position.x + NODE_GAP,
    y: beside.length ? lowest(beside) + ROW_GAP : after.position.y + lift,
  };
  return pasteCopy(draft, op.steps, place, before, () => [{ source: after.id, branch }]);
}
