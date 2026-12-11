import { describe, expect, test } from "vitest";

import { type RunDetails, waitingForOf } from "./run-steps";

describe("a step joining others", () => {
  const run = {
    edges: [
      { id: "e1", source: "a", target: "j" },
      { id: "e2", source: "b", target: "j" },
    ],
    nodes: [
      {
        id: "a",
        kind: "step",
        stepId: "video-trim",
        label: "Trim",
        input: {},
        position: { x: 0, y: 0 },
      },
      {
        id: "b",
        kind: "step",
        stepId: "video-cut",
        label: "Cut",
        input: {},
        position: { x: 0, y: 1 },
      },
      { id: "j", kind: "step", stepId: "video-concatenate", input: {}, position: { x: 1, y: 0 } },
    ],
  } as unknown as Pick<RunDetails, "edges" | "nodes">;
  const statuses = (a: string, b: string) =>
    new Map([
      ["a", { status: a }],
      ["b", { status: b }],
    ]);

  test("names the steps it still waits for once one side has finished", () => {
    expect(
      waitingForOf({ id: "j" }, { status: "pending" }, run, statuses("done", "running")),
    ).toEqual(["Cut"]);
  });

  test("says nothing while no side has finished, or once it has started", () => {
    expect(
      waitingForOf({ id: "j" }, { status: "pending" }, run, statuses("running", "running")),
    ).toEqual([]);
    expect(
      waitingForOf({ id: "j" }, { status: "running" }, run, statuses("done", "running")),
    ).toEqual([]);
  });
});
