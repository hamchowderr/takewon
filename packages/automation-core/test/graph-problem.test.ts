import { describe, expect, it } from "vitest";
import { type AutomationEdge, type AutomationNode, FAILURE_WAY, graphProblem } from "../src";

const at = { x: 0, y: 0 };
const step = (id: string, more: Partial<AutomationNode> = {}): AutomationNode => ({
  id,
  kind: "step",
  stepId: "video-trim",
  input: {},
  position: at,
  ...more,
});
const line = (source: string, target: string, branch?: string): AutomationEdge => ({
  id: `${source}>${target}`,
  source,
  target,
  ...(branch === undefined ? {} : { branch }),
});

describe("what keeps an automation from running", () => {
  it("names each problem with the steps", () => {
    expect(graphProblem([], [])).toBe("Add at least one step.");
    expect(graphProblem([step("a"), step("a")], [])).toBe("Two steps share the same id.");
    expect(graphProblem([step("a", { stepId: undefined })], [])).toBe(
      "A step has no action chosen.",
    );
  });

  it("names each problem with the connections", () => {
    const two = [step("a"), step("b")];
    expect(graphProblem(two, [line("a", "gone")])).toBe(
      "A connection points at a step that no longer exists.",
    );
    expect(graphProblem(two, [line("a", "a")])).toBe("A step cannot feed itself.");
    expect(graphProblem(two, [line("a", "b"), line("a", "b")])).toBe(
      "Two steps are connected twice.",
    );
    expect(graphProblem(two, [line("a", "b", "yes")])).toBe(
      "Only an If step has more than one way out.",
    );
    expect(graphProblem(two, [line("a", "b"), line("b", "a")])).toBe(
      "The steps form a loop. Remove one connection.",
    );
  });

  it("checks the ways out of an If and the way for when a step fails", () => {
    const branching = [step("if", { kind: "if", stepId: undefined }), step("b")];
    expect(graphProblem(branching, [line("if", "b", "maybe")])).toMatch(
      /^A connection out of an If step has to leave by /,
    );
    expect(graphProblem(branching, [line("if", "b", FAILURE_WAY)])).toBe(
      "Only a step that does work can have a way for when it fails.",
    );
    expect(graphProblem([step("a"), step("b")], [line("a", "b", FAILURE_WAY)])).toBeNull();
  });
});
