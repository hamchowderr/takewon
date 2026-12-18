import {
  type AutomationDraft,
  type AutomationEdge,
  type AutomationNode,
  startsByTrigger,
  triggersOf,
} from "@takewon/automation-core";
import { type FlowNode, type StepFlowNode, type TriggerFlowNode } from "./flow-nodes";
import { triggerPositions } from "./flow-layout";

/** True when the keyboard is in something that has its own undo, such as a text box. */
export function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

export function toFlowNode(node: AutomationNode): StepFlowNode {
  const { position, ...content } = node;
  return { id: node.id, type: "step", position, data: { node: content } };
}

/** What starts the automation: its first trigger, any others, and what each one starts. */
export type TriggerSet = Pick<AutomationDraft, "trigger" | "moreTriggers" | "triggerStarts">;

export function triggerSetOf(source: TriggerSet): TriggerSet {
  return {
    trigger: source.trigger,
    ...(source.moreTriggers?.length ? { moreTriggers: source.moreTriggers } : {}),
    ...(source.triggerStarts ? { triggerStarts: source.triggerStarts } : {}),
  };
}

/**
 * A box on the canvas for each trigger. One already shown keeps its place unless `place`
 * says to put every trigger back beside the steps it starts; a new one is put there.
 */
export function triggerNodes(
  set: TriggerSet,
  steps: AutomationNode[],
  edges: AutomationEdge[],
  current: FlowNode[] = [],
  place = false,
  select?: string,
): TriggerFlowNode[] {
  const all = triggersOf(set);
  const places = triggerPositions(
    all.map(({ id }) => id),
    steps,
    startsByTrigger({ ...set, nodes: steps, edges }),
  );
  return all.map(({ id, trigger }) => {
    const shown = current.find((node) => node.id === id && node.type === "trigger");
    return {
      id,
      type: "trigger",
      position: shown && !place ? shown.position : (places.get(id) ?? { x: 0, y: 0 }),
      data: { trigger },
      // The last trigger cannot go: an automation needs something to start it.
      deletable: all.length > 1,
      selected: select !== undefined ? select === id : (shown?.selected ?? false),
    };
  });
}
