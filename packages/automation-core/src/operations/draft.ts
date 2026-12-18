/** An automation draft, the changes that can be made to it, and the checks every change shares. */

import { type AutomationEdge, type AutomationNode } from "../graph";
import { branchesOfKind, canFailOver, FAILURE_WAY } from "../logic";
import { nodeTypeOf } from "../registry";

import { type JoinMode } from "../join";
import { type StarterTrigger } from "../starters";
import { type MoreTrigger, triggersOf } from "../triggers";

export interface AutomationDraft {
  name: string;
  /** The first trigger. An automation can have more; see triggers.ts. */
  trigger: StarterTrigger;
  /** Any triggers after the first, each with the steps it starts. */
  moreTriggers?: MoreTrigger[];
  /** Which first steps the first trigger starts; left out, all that no other trigger starts. */
  triggerStarts?: string[];
  nodes: AutomationNode[];
  edges: AutomationEdge[];
}

export type Operation =
  /** Adds a step. `after` connects it behind that step; `before` too puts it on that line. */
  | {
      op: "add";
      type: string;
      /** Optional id for the new step; one is made up when it is left out or taken. */
      id?: string;
      after?: string;
      before?: string;
      /**
       * Which way out of `after` to hang it on, when `after` is an If: "yes" or "no".
       * Left out, it takes the first way nothing is connected to yet.
       */
      branch?: string;
      settings?: Record<string, unknown>;
      label?: string;
      /**
       * More steps the new one also follows, besides `after`. It then waits until all of
       * them have finished and runs once, with the files from all of them.
       */
      join?: string[];
    }
  /** Removes steps and joins what fed each one to what it fed. */
  | { op: "remove"; ids: string[] }
  /** `branch` says which way out of an If the connection leaves by: "yes" or "no". */
  | { op: "connect"; source: string; target: string; branch?: string }
  | { op: "disconnect"; source: string; target: string }
  /** Merges into a step's settings. A value of null clears that setting. */
  | { op: "set"; id: string; settings: Record<string, unknown> }
  /**
   * Says where a file field gets its file: "auto" (the nearest fitting file before the
   * step), "trigger" (the file that started the run), or the id of an earlier step.
   */
  | { op: "use"; id: string; field: string; from: string }
  | { op: "rename"; id: string; label: string }
  /**
   * How a step treats files when two or more lines meet at it: "all" (wait for every line,
   * then use every file; the default), "source" (pair files from the same upload),
   * "position" (pair files in order) or "first" (use whichever line finishes first).
   */
  | { op: "meet"; id: string; mode: JoinMode }
  /** Turns a step off (its files go straight on) or back on. */
  | { op: "switch"; id: string; on: boolean }
  /**
   * Copies steps, with the lines between them, and puts the copy beside them: fed by
   * whatever feeds the originals, with nothing after it yet.
   */
  | { op: "duplicate"; ids: string[] }
  /**
   * Puts copied steps on the canvas. With `after`, the copy carries on from that step
   * (by `branch`, for an If); without, it starts straight from the start.
   */
  | { op: "paste"; steps: StepsOnClipboard; after?: string; branch?: string }
  /** Changes a trigger: the first one, or the one with `id`. */
  | { op: "trigger"; trigger: StarterTrigger; id?: string }
  /**
   * Adds another trigger. It starts nothing until a step is added after it (`add` with
   * `after` set to its id) or it is connected to a step nothing else feeds (`connect`).
   * With `starts`, it starts those steps straight away. New ids are "__trigger_2" and up.
   */
  | { op: "addTrigger"; trigger: StarterTrigger; starts?: string[] }
  /** Removes a trigger. Removing the first one makes the next one the first. */
  | { op: "removeTrigger"; id: string }
  | { op: "name"; name: string }
  /** Lays the steps out left to right. */
  | { op: "tidy" };

export class OperationError extends Error {}

/** Steps copied from a canvas, with the lines between them. */
export interface StepsOnClipboard {
  nodes: AutomationNode[];
  edges: AutomationEdge[];
}

export function need(draft: AutomationDraft, id: string): AutomationNode {
  const node = draft.nodes.find((candidate) => candidate.id === id);
  if (!node) throw new OperationError(`There is no step called "${id}".`);
  return node;
}

/**
 * The way out of `source` a new connection leaves by: the one asked for, or the first
 * nothing hangs off yet. Undefined for a step with a single way out.
 */
export function wayOut(
  draft: AutomationDraft,
  source: AutomationNode,
  asked: string | undefined,
): string | undefined {
  const ways = branchesOfKind(source.kind);
  const title = source.label ?? nodeTypeOf(source)?.title ?? source.id;
  if (asked === FAILURE_WAY) {
    if (!canFailOver(source.kind)) {
      throw new OperationError(`${title} cannot have a way for when it fails.`);
    }
    return asked;
  }
  if (ways.length === 0) {
    if (asked !== undefined) throw new OperationError(`${title} has only one way out.`);
    return undefined;
  }
  if (asked !== undefined) {
    if (!ways.includes(asked)) {
      throw new OperationError(
        `${title} has no way out called "${asked}". Use ${ways.join(" or ")}.`,
      );
    }
    return asked;
  }
  const used = draft.edges.filter((edge) => edge.source === source.id).map((edge) => edge.branch);
  return ways.find((way) => !used.includes(way)) ?? ways[0];
}

export function link(source: string, target: string, branch: string | undefined): AutomationEdge {
  return { id: `${source}>${target}`, source, target, ...(branch ? { branch } : {}) };
}

export function withEdge(
  draft: AutomationDraft,
  source: string,
  target: string,
  asked?: string,
): AutomationEdge[] {
  const existing = draft.edges.find((other) => other.source === source && other.target === target);
  // Connecting two steps again only matters when it moves the line to another way out.
  if (existing && (asked === undefined || existing.branch === asked)) return draft.edges;
  const branch = wayOut(draft, need(draft, source), asked);
  return [...draft.edges.filter((other) => other !== existing), link(source, target, branch)];
}

export function hasOtherTriggers(draft: AutomationDraft): boolean {
  return (draft.moreTriggers?.length ?? 0) > 0;
}

export function needTrigger(draft: AutomationDraft, id: string): StarterTrigger {
  const found = triggersOf(draft).find((each) => each.id === id);
  if (!found) throw new OperationError(`There is no trigger called "${id}".`);
  return found.trigger;
}
