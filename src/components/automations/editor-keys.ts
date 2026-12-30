import {
  type AddedAfter,
  type AutomationEdge,
  type AutomationNode,
  FAILURE_WAY,
  isTriggerId,
  type Operation,
} from "@takewon/automation-core";
import type { OnConnectEnd } from "@xyflow/react";

type LetGo = Parameters<OnConnectEnd>[1];

/** What a keyboard shortcut on the canvas does. */
export type Shortcut = "copy" | "paste" | "duplicate" | "undo" | "redo";

type Keys = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

const LETTERS: Record<string, Shortcut> = { c: "copy", v: "paste", d: "duplicate" };

/**
 * The shortcut a key press means, or null. Copy, paste and duplicate work on the editor
 * tab only; undo and redo on every tab.
 */
export function shortcutOf(event: Keys, onEditor: boolean): Shortcut | null {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === "y") return "redo";
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  return onEditor && Object.hasOwn(LETTERS, key) ? LETTERS[key] : null;
}

/**
 * Where a line let go of over empty canvas carries on from: its step and the way out of
 * it, or null when nothing should open. From a trigger only when there are several: with
 * one, a step joined to nothing already runs from it.
 */
export function connectEndFrom(
  connection: Pick<LetGo, "toHandle" | "fromHandle" | "fromNode">,
  several: boolean,
): { from: string; way: string | undefined } | null {
  // Only over empty canvas: let go on (or near) a step a line may not join, nothing opens.
  if (connection.toHandle || connection.fromHandle?.type !== "source") return null;
  const from = connection.fromNode?.id;
  if (!from || (isTriggerId(from) && !several)) return null;
  return { from, way: connection.fromHandle.id ?? undefined };
}

type Place = {
  type: string;
  id: string;
  /** The line the step was asked for on, when it still joins two steps. */
  onLine: { source: string; target: string } | null;
  /** The step or trigger chosen on the canvas. */
  selected: { id: string; type?: string } | undefined;
  several: boolean;
  /** The way out of an If the "+" was pressed on. */
  onWay: string | undefined;
  /** Every step chosen on the canvas. */
  chosen: string[];
  /** The step the flow ends on, which a new step follows when nothing is chosen. */
  last?: string;
};

/**
 * The step the automation ends on: one nothing runs after (a line taken only when it fails
 * doesn't count). With several, the one furthest along the canvas, which reads left to
 * right; undefined when there are no steps.
 */
export function lastStepOf(
  nodes: Pick<AutomationNode, "id" | "position">[],
  edges: Pick<AutomationEdge, "source" | "branch">[],
): string | undefined {
  const goesOn = new Set(
    edges.filter((edge) => edge.branch !== FAILURE_WAY).map((edge) => edge.source),
  );
  const ends = nodes.filter((node) => !goesOn.has(node.id));
  const furthest = (ends.length > 0 ? ends : nodes).reduce<(typeof nodes)[number] | undefined>(
    (best, node) =>
      !best ||
      node.position.x > best.position.x ||
      (node.position.x === best.position.x && node.position.y < best.position.y)
        ? node
        : best,
    undefined,
  );
  return furthest?.id;
}

/** The operation that adds a new step where it was asked for. */
export function addOperation({
  type,
  id,
  onLine,
  selected,
  several,
  onWay,
  chosen,
  last,
}: Place): Extract<Operation, { op: "add" }> {
  if (onLine) {
    const after = isTriggerId(onLine.source) ? undefined : onLine.source;
    return { op: "add", type, id, before: onLine.target, after };
  }
  // After a trigger when one is chosen and there are several; with one, a step joined to
  // nothing already runs from it. With nothing chosen, after the step the flow ends on.
  const after =
    selected?.type === "step" || (selected?.type === "trigger" && several)
      ? selected.id
      : selected
        ? undefined
        : last;
  // With several steps chosen, the new step joins them: it runs once all have finished.
  const join = !onWay && chosen.length > 1 ? chosen.filter((other) => other !== after) : [];
  return {
    op: "add",
    type,
    id,
    after,
    ...(after && onWay ? { branch: onWay } : {}),
    ...(join.length > 0 ? { join } : {}),
  };
}

/**
 * The operation that adds `then` straight after the step `first` adds, with the new id
 * given. When `first` went between two steps, `then` goes between it and the next one.
 */
export function thenOperation(
  first: Extract<Operation, { op: "add" }>,
  id: string,
  then: AddedAfter,
): Extract<Operation, { op: "add" }> {
  const before = first.before ? { before: first.before } : {};
  return { op: "add", ...then, id, after: first.id, ...before };
}
