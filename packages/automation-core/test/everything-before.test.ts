import { describe, expect, it } from "vitest";

import { type AutomationEdge, everythingBefore } from "../src";

const edge = (source: string, target: string): AutomationEdge => ({
  id: `${source}-${target}`,
  source,
  target,
});

describe("everythingBefore", () => {
  it("finds every step with a path to the step, and nothing after or beside it", () => {
    // a → b → d → e, c → d, x → y
    const edges = [edge("a", "b"), edge("b", "d"), edge("c", "d"), edge("d", "e"), edge("x", "y")];
    expect(everythingBefore("d", edges).sort()).toEqual(["a", "b", "c"]);
    expect(everythingBefore("a", edges)).toEqual([]);
    expect(everythingBefore("e", edges).sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("counts a step reached two ways once", () => {
    const edges = [edge("a", "b"), edge("a", "c"), edge("b", "d"), edge("c", "d")];
    expect(everythingBefore("d", edges).sort()).toEqual(["a", "b", "c"]);
  });
});
