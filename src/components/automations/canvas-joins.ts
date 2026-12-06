import {
  type AutomationDraft,
  applyOperations,
  isTriggerId,
  type Operation,
} from "@takewon/automation-core";

/** The dots on the canvas, in px; a dragged step lands on them. */
export const GRID: [number, number] = [20, 20];

/** How near a step a line may be let go of and still join it, in px (n8n's is 60). */
export const CONNECT_RADIUS = 60;

type Joined = {
  source: string;
  target: string;
  sourceHandle?: string | null;
};

/**
 * What drawing a line from one step to another does, as the agent's own operations. Empty
 * when the line means nothing: into a trigger, into the step it came from, or from the only
 * trigger (every step nothing feeds already runs from it).
 */
export function joinOps(line: Joined, severalTriggers: boolean): Operation[] {
  if (line.source === line.target || isTriggerId(line.target)) return [];
  if (isTriggerId(line.source)) {
    return severalTriggers ? [{ op: "connect", source: line.source, target: line.target }] : [];
  }
  return [
    {
      op: "connect",
      source: line.source,
      target: line.target,
      ...(line.sourceHandle ? { branch: line.sourceHandle } : {}),
    },
  ];
}

/** Taking a line away, as the agent's own operation. */
export function unjoinOps(line: { source: string; target: string }): Operation[] {
  return [{ op: "disconnect", source: line.source, target: line.target }];
}

/** Whether the automation would take these changes: no loop, no second line, no rule broken. */
export function canApply(draft: AutomationDraft, ops: Operation[]): boolean {
  try {
    applyOperations(draft, ops);
    return true;
  } catch {
    return false;
  }
}
