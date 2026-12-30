/**
 * A recap post: an Agent step that writes a LinkedIn post about a recording from what was
 * said in it, after Chapters and show notes has read the recording. Nothing is posted; the
 * text shows on the run's page to copy. The ready-made and the step list both use it.
 */
import { NODE_GAP, type AutomationEdge, type AutomationNode } from "./graph";

export const RECAP_POST_LABEL = "Write a recap post";

export const RECAP_POST_SETTINGS = {
  prompt:
    "Write a LinkedIn post that recaps this recording for people who missed it. Start with one line that makes them stop scrolling, then three to five points the speakers made, each in a short line of its own, then one line inviting them to watch the full recording. Use only what was said in the recording and the chapters before you.",
  instructions:
    "Plain text under 1,300 characters, ready to paste. Speak as the team that ran it. Name speakers only as they named themselves. At most three hashtags, at the end. No emoji.",
  answer: "text",
  files: "all",
};

/** A step added straight after another from the step list: its kind, name and settings. */
export type AddedAfter = { type: string; label: string; settings: Record<string, unknown> };

/** The Agent step that writes the post, added after Chapters and show notes. */
export const RECAP_POST_STEP: AddedAfter = {
  type: "agent",
  label: RECAP_POST_LABEL,
  settings: RECAP_POST_SETTINGS,
};

/** Chapters and show notes, which reads what was said, then the Agent step that writes. */
export function recapPostSteps(column = 0): { nodes: AutomationNode[]; edges: AutomationEdge[] } {
  return {
    nodes: [
      {
        id: "chapters_1",
        kind: "chapters",
        input: {},
        position: { x: column * NODE_GAP, y: 0 },
      },
      {
        id: "agent_1",
        kind: "agent",
        label: RECAP_POST_LABEL,
        input: RECAP_POST_SETTINGS,
        position: { x: (column + 1) * NODE_GAP, y: 0 },
      },
    ],
    edges: [{ id: "chapters_1>agent_1", source: "chapters_1", target: "agent_1" }],
  };
}
