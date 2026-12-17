import { expect, test } from "vitest";
import type { Doc } from "../../_generated/dataModel";
import { approvalNodesOf, splitAgentFiles } from "./view";

test("the files of an Agent step set to once per file go under that step", () => {
  const rows = [
    { _id: "s1" },
    { _id: "f1", parentStepId: "s1" },
    { _id: "s2" },
    { _id: "f2", parentStepId: "s1" },
  ] as unknown as Doc<"runSteps">[];
  const { steps, filesOf } = splitAgentFiles(rows);
  expect(steps.map((one) => one._id)).toEqual(["s1", "s2"]);
  expect(filesOf.get("s1" as never)?.map((one) => one._id)).toEqual(["f1", "f2"]);
  expect(filesOf.has("s2" as never)).toBe(false);
});

test("approval and Agent steps can wait on a person", () => {
  const run = {
    nodes: [
      { id: "a", kind: "approval" },
      { id: "b", kind: "agent" },
      { id: "c", kind: "step" },
    ],
  } as unknown as Doc<"runs">;
  expect([...approvalNodesOf(run)]).toEqual(["a", "b"]);
});
