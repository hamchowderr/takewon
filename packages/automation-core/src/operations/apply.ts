/** Applying changes to a draft, one by one, each checked the same way wherever it comes from. */

import { graphProblem } from "../graph";
import { type AutomationNode } from "../graph";

import { nodeTypeOf, triggerTypeOf } from "../registry";
import { scheduleProblem } from "../schedule";

import { JOIN_MODES } from "../join";
import { type StarterTrigger } from "../starters";
import {
  addTrigger,
  FIRST_TRIGGER,
  isTriggerId,
  MAX_TRIGGERS,
  removeTrigger,
  replaceTrigger,
  setTriggerStarts,
  startsByTrigger,
  startSteps,
  tidyTriggers,
  triggersOf,
} from "../triggers";
import { fileFields, type Source, stepsBefore, withoutReferencesTo, writeSource } from "../wiring";
import {
  type AutomationDraft,
  type Operation,
  OperationError,
  need,
  needTrigger,
  hasOtherTriggers,
  withEdge,
} from "./draft";
import { bridgeEdges, tidyPositions } from "./layout";
import { pasteSteps } from "./clipboard";
import { add } from "./add";

/** Steps fed by the removed ones that start with nothing before them, and their triggers. */
function removeSteps(draft: AutomationDraft, ids: string[]): AutomationDraft {
  const removed = new Set(ids);
  // Which triggers start each removed step, and which steps each removed step fed.
  const byTrigger = startsByTrigger(draft);
  const nodes = draft.nodes
    .filter((node) => !removed.has(node.id))
    .map((node) => ({ ...node, input: withoutReferencesTo(node.input, ids) }));
  const edges = bridgeEdges(ids, draft.edges);
  let next: AutomationDraft = { ...draft, nodes, edges };
  if (!hasOtherTriggers(draft) && draft.triggerStarts === undefined) return next;
  // Whatever a removed start step fed, its triggers start now: walk down through removed
  // steps to the first ones left.
  const roots = new Set(startSteps(next));
  const reachedFrom = (start: string): string[] => {
    const found: string[] = [];
    const queue = [start];
    const seen = new Set<string>();
    while (queue.length > 0) {
      const at = queue.shift()!;
      if (seen.has(at)) continue;
      seen.add(at);
      if (!removed.has(at)) {
        if (roots.has(at)) found.push(at);
        continue;
      }
      for (const edge of draft.edges) if (edge.source === at) queue.push(edge.target);
    }
    return found;
  };
  const starts = new Map<string, string[]>();
  for (const [triggerId, list] of byTrigger) {
    starts.set(triggerId, [
      ...new Set(list.flatMap((id) => (removed.has(id) ? reachedFrom(id) : [id]))),
    ]);
  }
  next = {
    ...next,
    triggerStarts: starts.get(FIRST_TRIGGER) ?? [],
    moreTriggers: (draft.moreTriggers ?? []).map((each) => ({
      ...each,
      starts: starts.get(each.id) ?? [],
    })),
  };
  return tidyTriggers(next);
}

/** The triggers whose runs reach the step `nodeId`. */
function startingTriggers(draft: AutomationDraft, nodeId: string): StarterTrigger[] {
  if (!hasOtherTriggers(draft)) return [draft.trigger];
  const before = new Set([nodeId, ...stepsBefore(nodeId, draft.edges).flat()]);
  const byTrigger = startsByTrigger(draft);
  return triggersOf(draft)
    .filter(({ id }) => (byTrigger.get(id) ?? []).some((start) => before.has(start)))
    .map(({ trigger }) => trigger);
}

type Op<K extends Operation["op"]> = Extract<Operation, { op: K }>;
type Change<K extends Operation["op"]> = (draft: AutomationDraft, op: Op<K>) => AutomationDraft;

/** Whether `id` names a trigger rather than a step. */
function isTrigger(draft: AutomationDraft, id: string): boolean {
  return isTriggerId(id) && !draft.nodes.some((node) => node.id === id);
}

/** The draft with one step changed. */
function changeStep(
  draft: AutomationDraft,
  id: string,
  change: (node: AutomationNode) => AutomationNode,
): AutomationDraft {
  return { ...draft, nodes: draft.nodes.map((node) => (node.id === id ? change(node) : node)) };
}

/** The draft with one step's setting written, or cleared when the value is undefined. */
function withInput(
  draft: AutomationDraft,
  node: AutomationNode,
  values: Record<string, unknown>,
): AutomationDraft {
  const input = { ...node.input };
  for (const [name, value] of Object.entries(values)) {
    if (value === null || value === undefined) delete input[name];
    else input[name] = value;
  }
  return changeStep(draft, node.id, (other) => ({ ...other, input }));
}

/** The step without `key`, or with it set when `value` is given. */
function withField<K extends "off" | "join" | "label">(
  node: AutomationNode,
  key: K,
  value: AutomationNode[K] | undefined,
): AutomationNode {
  const rest = { ...node };
  delete rest[key];
  return value === undefined ? rest : { ...rest, [key]: value };
}

function scheduleCheck(trigger: StarterTrigger): void {
  if (trigger.kind !== "schedule") return;
  const problem = scheduleProblem(trigger.schedule);
  if (problem) throw new OperationError(problem);
}

const removeTriggerOp: Change<"removeTrigger"> = (draft, op) => {
  needTrigger(draft, op.id);
  if (triggersOf(draft).length === 1) {
    throw new OperationError("An automation needs a trigger. Change this one instead.");
  }
  return removeTrigger(draft, op.id);
};

const removeOp: Change<"remove"> = (draft, op) => {
  // Triggers can be removed along with steps, as when both are chosen on the canvas.
  const triggerIds = op.ids.filter((id) => isTrigger(draft, id));
  const stepIds = op.ids.filter((id) => !triggerIds.includes(id));
  for (const id of stepIds) need(draft, id);
  // A setting that pointed at a removed step goes back to being filled in by itself.
  let next = stepIds.length > 0 ? removeSteps(draft, stepIds) : draft;
  for (const id of triggerIds) next = removeTriggerOp(next, { op: "removeTrigger", id });
  return next;
};

const connect: Change<"connect"> = (draft, op) => {
  if (isTrigger(draft, op.source)) {
    needTrigger(draft, op.source);
    const target = need(draft, op.target);
    if (draft.edges.some((edge) => edge.target === target.id)) {
      throw new OperationError(
        `${target.label ?? nodeTypeOf(target)?.title ?? target.id} already comes after another step. A trigger can only start a step that nothing else feeds.`,
      );
    }
    if (op.branch !== undefined) throw new OperationError("A trigger has only one way out.");
    return setTriggerStarts(draft, op.source, target.id, true);
  }
  if (isTrigger(draft, op.target)) throw new OperationError("Nothing can lead into a trigger.");
  need(draft, op.source);
  need(draft, op.target);
  const edges = withEdge(draft, op.source, op.target, op.branch);
  const problem = graphProblem(draft.nodes, edges);
  if (problem) throw new OperationError(problem);
  return { ...draft, edges };
};

const disconnect: Change<"disconnect"> = (draft, op) => {
  if (isTrigger(draft, op.source)) {
    needTrigger(draft, op.source);
    return setTriggerStarts(draft, op.source, op.target, false);
  }
  return {
    ...draft,
    edges: draft.edges.filter((edge) => !(edge.source === op.source && edge.target === op.target)),
  };
};

const setSettings: Change<"set"> = (draft, op) => {
  const node = need(draft, op.id);
  const known = nodeTypeOf(node)?.settings.properties;
  const unknown = known && Object.keys(op.settings).find((name) => !Object.hasOwn(known, name));
  if (unknown) {
    throw new OperationError(
      `"${unknown}" is not a setting of ${nodeTypeOf(node)?.title ?? "this step"}.`,
    );
  }
  return withInput(draft, node, op.settings);
};

/** Where a file field gets its file, checked against the step and what runs before it. */
function sourceFor(draft: AutomationDraft, node: AutomationNode, op: Op<"use">): Source {
  const title = node.label ?? nodeTypeOf(node)?.title ?? "This step";
  if (op.from === "auto") {
    if (nodeTypeOf(node)?.automatic !== op.field) {
      throw new OperationError(
        `${title} cannot find "${op.field}" by itself. Point it at a step, the start, or set a fixed address.`,
      );
    }
    return { from: "auto" };
  }
  if (op.from === "trigger") {
    const starting = startingTriggers(draft, node.id);
    if (!starting.some((trigger) => triggerTypeOf(trigger).gives === "file")) {
      throw new OperationError("This automation's start hands over no file.");
    }
    return { from: "trigger" };
  }
  const other = need(draft, op.from);
  if (!stepsBefore(node.id, draft.edges).flat().includes(other.id)) {
    throw new OperationError(
      `${other.label ?? nodeTypeOf(other)?.title ?? other.id} does not run before ${title}. Connect it first.`,
    );
  }
  return { from: "step", id: other.id };
}

const useFile: Change<"use"> = (draft, op) => {
  const node = need(draft, op.id);
  const nodeType = nodeTypeOf(node);
  if (!nodeType || !fileFields(nodeType).includes(op.field)) {
    const title = node.label ?? nodeType?.title ?? "This step";
    throw new OperationError(`"${op.field}" is not a file setting of ${title}.`);
  }
  return withInput(draft, node, { [op.field]: writeSource(sourceFor(draft, node, op)) });
};

const switchStep: Change<"switch"> = (draft, op) => {
  const node = need(draft, op.id);
  if (!op.on && node.kind === "if") {
    throw new OperationError("An If cannot be turned off. Remove it instead.");
  }
  return changeStep(draft, op.id, (other) => withField(other, "off", op.on ? undefined : true));
};

const meet: Change<"meet"> = (draft, op) => {
  const node = need(draft, op.id);
  if (!JOIN_MODES.some((one) => one.value === op.mode)) {
    throw new OperationError(
      `Files can meet in these ways: ${JOIN_MODES.map((one) => one.value).join(", ")}.`,
    );
  }
  if ((op.mode === "source" || op.mode === "position") && node.kind !== "step") {
    throw new OperationError("Only a step that does work can pair files.");
  }
  return changeStep(draft, op.id, (other) =>
    withField(other, "join", op.mode === "all" ? undefined : op.mode),
  );
};

const rename: Change<"rename"> = (draft, op) => {
  need(draft, op.id);
  const label = op.label.trim().slice(0, 60);
  return changeStep(draft, op.id, (node) => withField(node, "label", label || undefined));
};

const changeTrigger: Change<"trigger"> = (draft, op) => {
  scheduleCheck(op.trigger);
  const id = op.id === undefined || op.id === "trigger" ? FIRST_TRIGGER : op.id;
  needTrigger(draft, id);
  return replaceTrigger(draft, id, op.trigger);
};

const addTriggerOp: Change<"addTrigger"> = (draft, op) => {
  if (triggersOf(draft).length >= MAX_TRIGGERS) {
    throw new OperationError(`An automation can have at most ${MAX_TRIGGERS} triggers.`);
  }
  scheduleCheck(op.trigger);
  const { kind } = op.trigger;
  if (
    (kind === "webhook" || kind === "manual") &&
    triggersOf(draft).some((each) => each.trigger.kind === kind)
  ) {
    throw new OperationError(
      kind === "webhook"
        ? "This automation already has a webhook trigger. It can only have one."
        : "This automation can already be started with Run now.",
    );
  }
  const roots = new Set(startSteps(draft));
  for (const id of op.starts ?? []) {
    need(draft, id);
    if (!roots.has(id)) {
      throw new OperationError(
        `"${id}" already comes after another step. A trigger can only start a step that nothing else feeds.`,
      );
    }
  }
  return addTrigger(draft, op.trigger, op.starts ?? []).automation;
};

const nameOp: Change<"name"> = (draft, op) => {
  const name = op.name.trim().slice(0, 80);
  if (!name) throw new OperationError("Give the automation a name.");
  return { ...draft, name };
};

const tidy: Change<"tidy"> = (draft) => {
  const positions = tidyPositions(
    draft.nodes.map((node) => node.id),
    draft.edges,
  );
  return {
    ...draft,
    nodes: draft.nodes.map((node) => ({
      ...node,
      position: positions.get(node.id) ?? node.position,
    })),
  };
};

/** Each change by name. */
const CHANGES: { [K in Operation["op"]]: Change<K> } = {
  add,
  remove: removeOp,
  connect,
  disconnect,
  set: setSettings,
  use: useFile,
  duplicate: (draft, op) => pasteSteps(draft, op).draft,
  paste: (draft, op) => pasteSteps(draft, op).draft,
  switch: switchStep,
  meet,
  rename,
  trigger: changeTrigger,
  addTrigger: addTriggerOp,
  removeTrigger: removeTriggerOp,
  name: nameOp,
  tidy,
};

/** Applies one change and returns the new draft. Throws OperationError when it cannot. */
export function applyOperation(draft: AutomationDraft, op: Operation): AutomationDraft {
  return (CHANGES[op.op] as Change<typeof op.op>)(draft, op);
}

/** Applies changes in order. Stops at the first that cannot be made and says which. */
export function applyOperations(draft: AutomationDraft, ops: Operation[]): AutomationDraft {
  return ops.reduce((current, op, index) => {
    try {
      const next = applyOperation(current, op);
      return next.moreTriggers || next.triggerStarts ? tidyTriggers(next) : next;
    } catch (caught) {
      if (caught instanceof OperationError) {
        throw new OperationError(`Change ${index + 1} (${op.op}): ${caught.message}`);
      }
      throw caught;
    }
  }, draft);
}
