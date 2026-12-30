import { describe, expect, it } from "vitest";

import { applyOperations, RECAP_POST_LABEL, RECAP_POST_STEP } from "@takewon/automation-core";

import { addOperation, connectEndFrom, lastStepOf, shortcutOf, thenOperation } from "./editor-keys";

const press = (key: string, more: Partial<KeyboardEvent> = {}) => ({
  key,
  metaKey: false,
  ctrlKey: true,
  altKey: false,
  shiftKey: false,
  ...more,
});

describe("shortcutOf", () => {
  it("reads copy, paste and duplicate on the editor tab", () => {
    expect(shortcutOf(press("c"), true)).toBe("copy");
    expect(shortcutOf(press("V", { ctrlKey: false, metaKey: true }), true)).toBe("paste");
    expect(shortcutOf(press("d"), true)).toBe("duplicate");
    expect(shortcutOf(press("c"), false)).toBeNull();
  });

  it("reads undo and redo on every tab", () => {
    expect(shortcutOf(press("z"), false)).toBe("undo");
    expect(shortcutOf(press("z", { shiftKey: true }), false)).toBe("redo");
    expect(shortcutOf(press("y"), false)).toBe("redo");
  });

  it("needs Ctrl or Cmd, without Alt", () => {
    expect(shortcutOf(press("c", { ctrlKey: false }), true)).toBeNull();
    expect(shortcutOf(press("z", { altKey: true }), true)).toBeNull();
    expect(shortcutOf(press("x"), true)).toBeNull();
    expect(shortcutOf(press("constructor"), true)).toBeNull();
  });
});

describe("connectEndFrom", () => {
  const source = { id: "yes", type: "source" } as never;
  const at = (fromNode: string, more = {}) =>
    ({ toHandle: null, fromHandle: source, fromNode: { id: fromNode }, ...more }) as never;

  it("carries on from the step and the way it left by", () => {
    expect(connectEndFrom(at("cut"), false)).toEqual({ from: "cut", way: "yes" });
  });

  it("opens nothing over a step, from a step's start, or from the only trigger", () => {
    expect(connectEndFrom(at("cut", { toHandle: {} }), false)).toBeNull();
    expect(connectEndFrom(at("cut", { fromHandle: { type: "target" } }), false)).toBeNull();
    expect(connectEndFrom(at("__trigger_1"), false)).toBeNull();
    expect(connectEndFrom(at("__trigger_1"), true)).toEqual({ from: "__trigger_1", way: "yes" });
  });
});

describe("addOperation", () => {
  const base = {
    type: "cut",
    id: "cut_2",
    onLine: null,
    selected: undefined,
    several: false,
    onWay: undefined,
    chosen: [],
  };

  it("puts the step on the line it was asked for", () => {
    expect(addOperation({ ...base, onLine: { source: "a", target: "b" } })).toEqual({
      op: "add",
      type: "cut",
      id: "cut_2",
      before: "b",
      after: "a",
    });
    expect(addOperation({ ...base, onLine: { source: "__trigger_1", target: "b" } })).toEqual({
      op: "add",
      type: "cut",
      id: "cut_2",
      before: "b",
      after: undefined,
    });
  });

  it("goes after the chosen step, on the way pressed", () => {
    expect(
      addOperation({ ...base, selected: { id: "if", type: "step" }, onWay: "no", chosen: ["if"] }),
    ).toEqual({ op: "add", type: "cut", id: "cut_2", after: "if", branch: "no" });
  });

  it("goes after a chosen trigger only when there are several", () => {
    const trigger = { id: "__trigger_2", type: "trigger" };
    expect(addOperation({ ...base, selected: trigger }).after).toBeUndefined();
    expect(addOperation({ ...base, selected: trigger, several: true }).after).toBe("__trigger_2");
  });

  it("joins several chosen steps", () => {
    expect(
      addOperation({ ...base, selected: { id: "a", type: "step" }, chosen: ["a", "b", "c"] }),
    ).toEqual({ op: "add", type: "cut", id: "cut_2", after: "a", join: ["b", "c"] });
  });

  it("goes after the step the flow ends on when nothing is chosen", () => {
    expect(addOperation({ ...base, last: "caption" }).after).toBe("caption");
  });

  it("follows the chosen step or trigger over the last step", () => {
    expect(
      addOperation({ ...base, selected: { id: "a", type: "step" }, chosen: ["a"], last: "z" })
        .after,
    ).toBe("a");
    const trigger = { id: "__trigger_1", type: "trigger" };
    expect(addOperation({ ...base, selected: trigger, last: "z" }).after).toBeUndefined();
  });
});

describe("lastStepOf", () => {
  const at = (id: string, x: number, y = 0) => ({ id, position: { x, y } });

  it("finds nothing on an empty canvas", () => {
    expect(lastStepOf([], [])).toBeUndefined();
  });

  it("is the step nothing runs after", () => {
    const nodes = [at("clean", 220), at("caption", 440)];
    expect(lastStepOf(nodes, [{ source: "clean" }])).toBe("caption");
  });

  it("doesn't count a line taken only when a step fails", () => {
    const nodes = [at("clean", 220), at("caption", 440), at("alert", 440, 160)];
    const edges = [{ source: "clean" }, { source: "caption", branch: "failed" }];
    expect(lastStepOf(nodes, edges)).toBe("caption");
  });

  it("takes the end furthest along when the flow splits", () => {
    const nodes = [at("if", 220), at("yes", 440, -80), at("no", 660, 80)];
    const edges = [
      { source: "if", branch: "yes" },
      { source: "if", branch: "no" },
    ];
    expect(lastStepOf(nodes, edges)).toBe("no");
  });
});

describe("thenOperation", () => {
  const step = (id: string, x: number) => ({
    id,
    kind: "step" as const,
    stepId: "video-caption",
    input: {},
    position: { x, y: 0 },
  });
  const draft = {
    name: "Talk",
    trigger: { kind: "manual" as const },
    nodes: [step("cut", 0), step("caption", 300)],
    edges: [{ id: "cut>caption", source: "cut", target: "caption" }],
  };
  const lines = (edges: { source: string; target: string }[]) =>
    edges.map((edge) => `${edge.source}>${edge.target}`).sort();

  it("adds the recap writer after Chapters at the end of the automation", () => {
    const first = addOperation({
      type: "chapters",
      id: "chapters_1",
      onLine: null,
      selected: undefined,
      several: false,
      onWay: undefined,
      chosen: [],
      last: "caption",
    });
    const made = applyOperations(draft, [first, thenOperation(first, "agent_1", RECAP_POST_STEP)]);
    expect(lines(made.edges)).toEqual(["caption>chapters_1", "chapters_1>agent_1", "cut>caption"]);
    const agent = made.nodes.find((node) => node.id === "agent_1");
    expect(agent?.label).toBe(RECAP_POST_LABEL);
    expect(agent?.input).toMatchObject({ answer: "text" });
  });

  it("keeps both on the line when they go between two steps", () => {
    const first = addOperation({
      type: "chapters",
      id: "chapters_1",
      onLine: { source: "cut", target: "caption" },
      selected: undefined,
      several: false,
      onWay: undefined,
      chosen: [],
      last: "caption",
    });
    const made = applyOperations(draft, [first, thenOperation(first, "agent_1", RECAP_POST_STEP)]);
    expect(lines(made.edges)).toEqual(["agent_1>caption", "chapters_1>agent_1", "cut>chapters_1"]);
  });
});
