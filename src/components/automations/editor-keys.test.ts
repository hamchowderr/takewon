import { describe, expect, it } from "vitest";

import { addOperation, connectEndFrom, shortcutOf } from "./editor-keys";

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
});
