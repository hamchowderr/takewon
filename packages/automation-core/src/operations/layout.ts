/** Where steps sit on the canvas, and how lines are joined up when steps go. */

import { NODE_GAP } from "../graph";
import { type AutomationEdge } from "../graph";
import { FAILURE_WAY } from "../logic";

export const ROW_GAP = 150;

/** A short readable id such as "caption_2", used in {{steps.caption_2.url}}. */
export function newNodeId(existing: { id: string }[], base: string): string {
  const stem =
    (base.split(/[-:]/).pop() ?? "step").replace(/[^a-z0-9]/gi, "").toLowerCase() || "step";
  const taken = new Set(existing.map((node) => node.id));
  for (let n = 1; ; n++) {
    const id = `${stem}_${n}`;
    if (!taken.has(id)) return id;
  }
}

/** Edges left after removing steps, with each removed step's neighbours joined up. */
export function bridgeEdges<
  E extends { id: string; source: string; target: string; branch?: string },
>(removed: string[], edges: E[]): (E | AutomationEdge)[] {
  let next: (E | AutomationEdge)[] = edges;
  for (const id of removed) {
    const feeding = next.filter((edge) => edge.target === id);
    // What hung off the way for when it fails is not joined up: it was never the main flow.
    const targets = next
      .filter((edge) => edge.source === id && edge.branch !== FAILURE_WAY)
      .map((edge) => edge.target);
    next = next.filter((edge) => edge.source !== id && edge.target !== id);
    for (const { source, branch } of feeding) {
      for (const target of targets) {
        if (!next.some((edge) => edge.source === source && edge.target === target)) {
          // What followed the removed step stays on the same way out of an If before it.
          next = [
            ...next,
            { id: `${source}>${target}`, source, target, ...(branch ? { branch } : {}) },
          ];
        }
      }
    }
  }
  return next;
}

/**
 * Positions that read left to right: each step one place right of the furthest step
 * feeding it, and steps that share a place stacked and centred.
 */
export function tidyPositions(
  nodeIds: string[],
  edges: { source: string; target: string; branch?: string }[],
): Map<string, { x: number; y: number }> {
  const depth = new Map<string, number>();
  const depthOf = (id: string, seen: Set<string>): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const sources = edges.filter((edge) => edge.target === id).map((edge) => edge.source);
    const value = sources.length ? Math.max(...sources.map((s) => depthOf(s, seen))) + 1 : 0;
    depth.set(id, value);
    return value;
  };
  const columns = new Map<number, string[]>();
  for (const id of nodeIds) {
    const column = depthOf(id, new Set());
    columns.set(column, [...(columns.get(column) ?? []), id]);
  }
  // What hangs off an If's "no" sits below what hangs off its "yes", and what runs when a
  // step fails sits below the rest.
  const below = (id: string) =>
    edges.some((e) => e.target === id && e.branch === FAILURE_WAY)
      ? 2
      : edges.some((e) => e.target === id && e.branch === "no")
        ? 1
        : 0;
  const positions = new Map<string, { x: number; y: number }>();
  for (const [column, unsorted] of columns) {
    const ids = [...unsorted].sort((a, b) => below(a) - below(b));
    ids.forEach((id, row) =>
      positions.set(id, { x: column * NODE_GAP, y: (row - (ids.length - 1) / 2) * ROW_GAP }),
    );
  }
  return positions;
}
