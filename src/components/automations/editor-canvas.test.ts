import { describe, expect, test } from "vitest";

import { chosenAfter } from "./editor-canvas";

describe("chosen trigger lines", () => {
  test("selecting adds a line, unselecting and removing take it away", () => {
    const start = new Set(["t1>a", "t1>b"]);
    const next = chosenAfter(start, [
      { type: "select", id: "t1>c", selected: true },
      { type: "select", id: "t1>a", selected: false },
      { type: "remove", id: "t1>b" },
    ]);
    expect([...next].sort()).toEqual(["t1>c"]);
    // The set it started from is left as it was.
    expect([...start].sort()).toEqual(["t1>a", "t1>b"]);
  });
});
