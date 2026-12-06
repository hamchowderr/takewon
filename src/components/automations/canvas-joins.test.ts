import { type AutomationDraft, applyOperations } from "@takewon/automation-core";
import { describe, expect, test } from "vitest";

import { canApply, joinOps, unjoinOps } from "./canvas-joins";

const empty: AutomationDraft = {
  name: "Lines",
  trigger: { kind: "manual" },
  nodes: [],
  edges: [],
};

/** Transcribe, then trim, then a thumbnail: one line after another. */
function inARow(): AutomationDraft {
  return applyOperations(empty, [
    { op: "add", type: "step:media-transcribe", id: "a" },
    { op: "add", type: "step:video-trim", id: "b", after: "a" },
    { op: "add", type: "step:video-thumbnail", id: "c", after: "b" },
  ]);
}

describe("drawing a line on the canvas", () => {
  test("a line between two steps is the agent's connect, carrying the way out it left by", () => {
    expect(joinOps({ source: "a", target: "c" }, false)).toEqual([
      { op: "connect", source: "a", target: "c" },
    ]);
    expect(joinOps({ source: "if", target: "c", sourceHandle: "yes" }, false)).toEqual([
      { op: "connect", source: "if", target: "c", branch: "yes" },
    ]);
  });

  test("a line into its own step, into a trigger, or from the only trigger means nothing", () => {
    expect(joinOps({ source: "a", target: "a" }, false)).toEqual([]);
    expect(joinOps({ source: "a", target: "__trigger" }, true)).toEqual([]);
    expect(joinOps({ source: "__trigger", target: "a" }, false)).toEqual([]);
    expect(joinOps({ source: "__trigger", target: "a" }, true)).toEqual([
      { op: "connect", source: "__trigger", target: "a" },
    ]);
  });

  test("only a line the automation could keep is accepted: no loop back, no second line", () => {
    const draft = inARow();
    expect(canApply(draft, joinOps({ source: "a", target: "c" }, false))).toBe(true);
    // c back to a would go round in a loop.
    expect(canApply(draft, joinOps({ source: "c", target: "a" }, false))).toBe(false);
  });

  test("dragging a line's end to another step takes the old line away first", () => {
    const draft = inARow();
    const moved = [
      ...unjoinOps({ source: "b", target: "c" }),
      ...joinOps({ source: "a", target: "c" }, false),
    ];
    expect(canApply(draft, moved)).toBe(true);
    const after = applyOperations(draft, moved);
    expect(after.edges.map(({ source, target }) => `${source}>${target}`).sort()).toEqual([
      "a>b",
      "a>c",
    ]);
  });
});
