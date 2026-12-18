import { describe, expect, test } from "vitest";

import { toolWords } from "./tool-words";

const linesFor = (operations: Record<string, unknown>[]) =>
  toolWords("change_automation", { operations })?.lines;

describe("each kind of automation change in plain words", () => {
  test("names triggers, renames, lines and unknown changes", () => {
    expect(
      linesFor([
        { op: "disconnect" },
        { op: "rename", label: "Hook" },
        { op: "rename" },
        { op: "addTrigger", trigger: { kind: "schedule" } },
        { op: "removeTrigger" },
        { op: "name" },
        { op: "remove" },
        { op: "mystery" },
      ]),
    ).toEqual([
      "Take away the line between two steps",
      'Rename a step to "Hook"',
      "Rename a step",
      `Also start it with: ${linesFor([{ op: "trigger", trigger: { kind: "schedule" } }])![0]!.replace("Start it with: ", "")}`,
      "Remove a trigger",
      "Rename the automation",
      "Remove 1 step",
      "Make a change",
    ]);
  });
});

describe("a workflow set-up in plain words", () => {
  test("a team workflow anyone approves, that waits, or decides after hours", () => {
    expect(
      toolWords("set_up_workflow", {
        clientId: null,
        review: { reviewers: [], timeLimit: 0 },
      }).lines,
    ).toEqual([
      "For your team, not a client",
      "Anyone on the team can approve",
      "Waits until someone decides",
    ]);
    expect(
      toolWords("set_up_workflow", { clientId: "c1", review: { timeLimit: 3 } }).lines,
    ).toEqual(["For one of your clients", "Decides by itself after 3 hours"]);
    expect(toolWords("set_up_workflow", {}).lines).toEqual([
      "Its automations become one workflow with one review",
    ]);
  });
});
