import { FAILURE_WAY } from "@takewon/automation-core";
import { describe, expect, it } from "vitest";

import { failWayOf } from "./editor-shown";

describe("failWayOf", () => {
  const draft = { edges: [{ id: "e", source: "cut", target: "mail", branch: FAILURE_WAY }] };

  it("is used when a line leaves the step by it", () => {
    expect(failWayOf(draft, { id: "cut" })).toBe("used");
  });

  it("is offered on a chosen step, and not shown otherwise", () => {
    expect(failWayOf(draft, { id: "mail", selected: true })).toBe("offered");
    expect(failWayOf(draft, { id: "mail" })).toBeUndefined();
  });
});
