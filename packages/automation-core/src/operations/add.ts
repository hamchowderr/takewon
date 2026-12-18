/** Adding a step, on its own or between, after or alongside others. */

import { graphProblem, MAX_NODES, NODE_GAP } from "../graph";
import { type AutomationEdge, type AutomationNode } from "../graph";
import { branchesOfKind, FAILURE_WAY } from "../logic";
import { defaultSettings, getNodeType, savedKind } from "../registry";

import {
  FIRST_TRIGGER,
  isTriggerId,
  setTriggerStarts,
  startsOf,
  triggersStarting,
} from "../triggers";

import {
  type AutomationDraft,
  type Operation,
  OperationError,
  need,
  needTrigger,
  hasOtherTriggers,
  link,
  wayOut,
} from "./draft";
import { ROW_GAP, newNodeId } from "./layout";

type AddOp = Extract<Operation, { op: "add" }>;
type Point = { x: number; y: number };
type Lines = { nodes: AutomationNode[]; edges: AutomationEdge[]; position: Point };

/** What the new step comes after: a step, a trigger, or nothing. */
function placeOf(draft: AutomationDraft, op: AddOp) {
  // "after the trigger" is what a step with no `after` already does, so take it that way
  // rather than as a step called "trigger" (unless there really is one).
  const afterFirst =
    (op.after === "trigger" || op.after === FIRST_TRIGGER) &&
    !draft.nodes.some((node) => node.id === op.after);
  const afterTrigger = afterFirst || (op.after !== undefined && isTriggerId(op.after));
  if (afterTrigger && !afterFirst) needTrigger(draft, op.after!);
  return {
    // Which trigger starts the new step, when it comes straight after one.
    startedBy: afterTrigger ? (afterFirst ? FIRST_TRIGGER : op.after!) : undefined,
    after: op.after && !afterTrigger ? need(draft, op.after) : undefined,
    before: op.before ? need(draft, op.before) : undefined,
  };
}

function idFor(draft: AutomationDraft, op: AddOp): string {
  const taken = op.id && draft.nodes.some((node) => node.id === op.id);
  return op.id && !taken && /^[a-z][a-z0-9_]{0,39}$/.test(op.id)
    ? op.id
    : newNodeId(draft.nodes, op.type);
}

/** The new step takes the place of `before`, and everything from there moves along. */
function putBefore(
  draft: AutomationDraft,
  op: AddOp,
  id: string,
  kind: AutomationNode["kind"],
  before: AutomationNode,
  after: AutomationNode | undefined,
): Lines {
  const nodes = draft.nodes.map((node) =>
    node.position.x >= before.position.x
      ? { ...node, position: { ...node.position, x: node.position.x + NODE_GAP } }
      : node,
  );
  const feeding = draft.edges.filter(
    (other) => other.target === before.id && (!after || other.source === after.id),
  );
  const edges = [
    ...draft.edges.filter((other) => !feeding.includes(other)),
    // Each line that fed the step after keeps the way out it left by.
    ...(feeding.length > 0 || !after
      ? feeding.map((other) => link(other.source, id, other.branch))
      : [link(after.id, id, wayOut(draft, after, op.branch))]),
    // A new If carries on by its first way out.
    link(id, before.id, branchesOfKind(kind)[0]),
  ];
  return { nodes, edges, position: { ...before.position } };
}

/** Below a group of steps, in the column of the leftmost. */
function below(nodes: AutomationNode[]): Point {
  return {
    x: Math.min(...nodes.map((node) => node.position.x)),
    y: Math.max(...nodes.map((node) => node.position.y)) + ROW_GAP,
  };
}

/** The new step goes after `after`, after a trigger, or on its own. */
function putAfter(
  draft: AutomationDraft,
  op: AddOp,
  id: string,
  after: AutomationNode | undefined,
  startedBy: string | undefined,
): Lines {
  const { nodes, edges } = draft;
  if (after) {
    const branch = wayOut(draft, after, op.branch);
    // The two ways out of an If fan apart, "yes" above and "no" below; what runs when a
    // step fails hangs a row below it.
    const lift =
      branch === undefined
        ? 0
        : branch === FAILURE_WAY
          ? ROW_GAP
          : (branch === "no" ? 1 : -1) * (ROW_GAP / 2);
    return {
      nodes,
      edges: [...edges, link(after.id, id, branch)],
      position: { x: after.position.x + NODE_GAP, y: after.position.y + lift },
    };
  }
  const triggerSteps =
    startedBy && hasOtherTriggers(draft)
      ? startsOf(draft, startedBy).map((other) => need(draft, other))
      : [];
  // Below the other steps this trigger starts; a step joined to nothing starts from the
  // start, so it goes in the first column, below everything else.
  if (triggerSteps.length > 0) return { nodes, edges, position: below(triggerSteps) };
  return { nodes, edges, position: nodes.length === 0 ? { x: 0, y: 0 } : below(nodes) };
}

/** Lines from the other steps the new one waits for, and where it then sits. */
function joinUp(
  draft: AutomationDraft,
  op: AddOp,
  id: string,
  lines: Lines,
  place: { after?: AutomationNode; before?: AutomationNode },
): Lines & { joined: boolean } {
  const joined = (op.join ?? []).filter((other) => other !== place.after?.id);
  if (joined.length === 0) return { ...lines, joined: false };
  if (!place.after || place.before) {
    throw new OperationError("To join steps, say which step it comes after too.");
  }
  const sources = [place.after, ...joined.map((other) => need(draft, other))];
  let edges = lines.edges;
  for (const source of sources.slice(1)) {
    edges = [...edges, link(source.id, id, wayOut({ ...draft, edges }, source, undefined))];
  }
  // It sits one place right of the furthest step it waits for, level with their middle.
  const position = {
    x: Math.max(...sources.map((source) => source.position.x)) + NODE_GAP,
    y: Math.round(sources.reduce((sum, source) => sum + source.position.y, 0) / sources.length),
  };
  return { nodes: lines.nodes, edges, position, joined: true };
}

/** The draft with the new step in, and the triggers that start it. */
function withStarts(
  draft: AutomationDraft,
  withStep: AutomationDraft,
  id: string,
  place: { after?: AutomationNode; before?: AutomationNode; startedBy?: string },
): AutomationDraft {
  const { after, before, startedBy } = place;
  const several = hasOtherTriggers(draft) || draft.triggerStarts !== undefined;
  if (several && before && !after && !draft.edges.some((edge) => edge.target === before.id)) {
    // Put in front of a step a trigger starts: the new step is started by its triggers.
    let next: AutomationDraft = {
      ...withStep,
      triggerStarts: startsOf(draft, FIRST_TRIGGER),
      moreTriggers: (draft.moreTriggers ?? []).map((each) => ({
        ...each,
        starts: startsOf(draft, each.id),
      })),
    };
    for (const triggerId of triggersStarting(draft, before.id)) {
      next = setTriggerStarts(next, triggerId, id, true);
    }
    return next;
  }
  if (startedBy && startedBy !== FIRST_TRIGGER) {
    // Written out before the step exists, so the first trigger does not take it too.
    const firstNow = startsOf(draft, FIRST_TRIGGER);
    return setTriggerStarts({ ...withStep, triggerStarts: firstNow }, startedBy, id, true);
  }
  // A step joined to nothing is started by the first trigger, like on its own.
  if (after || before || !several || startsOf(withStep, FIRST_TRIGGER).includes(id)) {
    return withStep;
  }
  return setTriggerStarts(withStep, FIRST_TRIGGER, id, true);
}

/** Adds a step, on its own, after a step or trigger, before a step, or joining several. */
export function add(draft: AutomationDraft, op: AddOp): AutomationDraft {
  const nodeType = getNodeType(op.type);
  const kind = savedKind(op.type);
  if (!nodeType || !kind) {
    throw new OperationError(`"${op.type}" is not a step that can be added.`);
  }
  if (draft.nodes.length >= MAX_NODES) {
    throw new OperationError(`An automation can have at most ${MAX_NODES} steps.`);
  }
  const place = placeOf(draft, op);
  const id = idFor(draft, op);
  const lines = place.before
    ? putBefore(draft, op, id, kind.kind, place.before, place.after)
    : putAfter(draft, op, id, place.after, place.startedBy);
  const { nodes, edges, position, joined } = joinUp(draft, op, id, lines, place);
  const node: AutomationNode = {
    id,
    ...kind,
    ...(op.label ? { label: op.label.trim().slice(0, 60) } : {}),
    input: { ...defaultSettings(nodeType), ...(op.settings ?? {}) },
    position,
  };
  const problem = joined ? graphProblem([...nodes, node], edges) : null;
  if (problem) throw new OperationError(problem);
  return withStarts(draft, { ...draft, nodes: [...nodes, node], edges }, id, place);
}
