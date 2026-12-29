import {
  type AutomationEdge,
  branchesOfKind,
  FAILURE_WAY,
  NODE_GAP,
} from "@takewon/automation-core";
import { type Edge, MarkerType } from "@xyflow/react";
import { TRIGGER_ID } from "./node-look";

/** How every line on the canvas is drawn: with an arrow showing which way files go. */
export function flowEdge<T extends { id: string; source: string; target: string }>(edge: T) {
  return { ...edge, type: "flow" as const, markerEnd: { type: MarkerType.ArrowClosed } };
}

/** A saved connection as the canvas holds it. The way out of an If becomes the handle it leaves by. */
export function canvasEdge({ id, source, target, branch }: AutomationEdge): Edge {
  return { id, source, target, ...(branch ? { sourceHandle: branch } : {}) };
}

/** A connection on the canvas as it is saved. */
export function savedEdge(edge: Edge): AutomationEdge {
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    ...(edge.sourceHandle ? { branch: edge.sourceHandle } : {}),
  };
}

/** The ways out of each If that nothing hangs off yet, by step id. */
export function openWaysOf(
  nodes: { id: string; kind: string }[],
  edges: AutomationEdge[],
): Map<string, string[]> {
  return new Map(
    nodes.flatMap((node) => {
      const ways = branchesOfKind(node.kind);
      if (ways.length === 0) return [];
      const used = edges.filter((edge) => edge.source === node.id).map((edge) => edge.branch);
      return [[node.id, ways.filter((way) => !used.includes(way))]];
    }),
  );
}

/** Where the trigger sits: one place to the left of the first step. */
export function triggerPosition(nodes: { position: { x: number; y: number } }[]) {
  if (nodes.length === 0) return { x: -NODE_GAP, y: 0 };
  const left = Math.min(...nodes.map((node) => node.position.x));
  const firsts = nodes.filter((node) => node.position.x === left);
  const y = firsts.reduce((sum, node) => sum + node.position.y, 0) / firsts.length;
  return { x: left - NODE_GAP, y };
}

/**
 * Lines from the trigger to every step that nothing else feeds. With several triggers,
 * `starts` says which steps each one starts, and those lines can be chosen and deleted
 * like any other.
 */
export function triggerEdges(
  nodeIds: string[],
  edges: { target: string }[],
  starts?: Map<string, string[]>,
): Edge[] {
  if (starts && starts.size > 1) {
    const known = new Set(nodeIds);
    return [...starts].flatMap(([triggerId, ids]) =>
      ids
        .filter((id) => known.has(id))
        .map((id) => flowEdge({ id: `${triggerId}>${id}`, source: triggerId, target: id })),
    );
  }
  const fed = new Set(edges.map((edge) => edge.target));
  return nodeIds
    .filter((id) => !fed.has(id))
    .map((id) =>
      flowEdge({
        id: `${TRIGGER_ID}>${id}`,
        source: TRIGGER_ID,
        target: id,
        deletable: false,
        selectable: false,
        focusable: false,
      }),
    );
}

/**
 * Where each trigger sits: one place left of the steps it starts, level with their
 * middle, and a trigger that starts nothing below the others. Triggers that would land
 * on the same spot are stacked.
 */
export function triggerPositions(
  triggerIds: string[],
  nodes: { id: string; position: { x: number; y: number } }[],
  starts: Map<string, string[]>,
): Map<string, { x: number; y: number }> {
  const places = new Map<string, { x: number; y: number }>();
  if (triggerIds.length <= 1) {
    for (const id of triggerIds) places.set(id, triggerPosition(nodes));
    return places;
  }
  const left = nodes.length ? Math.min(...nodes.map((node) => node.position.x)) : 0;
  const taken: { x: number; y: number }[] = [];
  const free = (place: { x: number; y: number }) => {
    let y = place.y;
    while (taken.some((other) => other.x === place.x && Math.abs(other.y - y) < 120)) y += 150;
    const spot = { x: place.x, y };
    taken.push(spot);
    return spot;
  };
  const idle: string[] = [];
  for (const id of triggerIds) {
    const started = nodes.filter((node) => (starts.get(id) ?? []).includes(node.id));
    if (started.length === 0) {
      idle.push(id);
      continue;
    }
    const x = Math.min(...started.map((node) => node.position.x)) - NODE_GAP;
    const y = started.reduce((sum, node) => sum + node.position.y, 0) / started.length;
    places.set(id, free({ x: Math.min(x, left - NODE_GAP), y }));
  }
  for (const id of idle) {
    const lowest = Math.max(0, ...nodes.map((node) => node.position.y), ...taken.map((p) => p.y));
    places.set(id, free({ x: left - NODE_GAP, y: lowest + 150 }));
  }
  return places;
}

/** Ids of the steps nothing follows. */
export function lastNodeIds(
  nodeIds: string[],
  edges: { source: string; sourceHandle?: string | null }[],
): Set<string> {
  // A step that only has a way for when it fails still offers to carry on.
  const feeding = new Set(
    edges.filter((edge) => edge.sourceHandle !== FAILURE_WAY).map((edge) => edge.source),
  );
  return new Set(nodeIds.filter((id) => !feeding.has(id)));
}

/** How close a phone's canvas is drawn: near full size, so each step's name can be read. */
export const PHONE_ZOOM = 0.9;

/**
 * Where the canvas looks. A wide screen fits the whole automation in view. A phone would
 * shrink a long automation until no name could be read, so it shows the first step near
 * full size at the left, with the next one peeking in at the right edge to swipe to.
 */
export function canvasFit<T extends object>(
  fit: T,
  phone: boolean,
  nodes: { id: string; position: { x: number }; hidden?: boolean }[],
) {
  if (!phone) return fit;
  const first = nodes
    .filter((node) => !node.hidden)
    .reduce<(typeof nodes)[number] | undefined>(
      (left, node) => (!left || node.position.x < left.position.x ? node : left),
      undefined,
    );
  if (!first) return fit;
  return {
    ...fit,
    nodes: [{ id: first.id }],
    minZoom: PHONE_ZOOM,
    maxZoom: PHONE_ZOOM,
    padding: { left: "16px", right: "50%", top: "40px", bottom: "90px" },
  };
}
