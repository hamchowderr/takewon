// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import type { AgentControllerMessage } from "@/lib/agent-controller/events";

import { stepRows, transcriptBlocks, TurnSteps } from "./turn-steps";

afterEach(cleanup);

const key = (id: string, i: number) => `${id}:${i}`;
const call = (id: string, name: string) => ({ type: "tool_call", id, name, args: {} });
const done = (id: string, name: string) => ({ type: "tool_result", id, name, result: {} });
const words = (call: { name: string }) => ({ title: `Doing ${call.name}` });

describe("the conversation as blocks", () => {
  test("every run of tool calls between the agent's words is one group of steps", () => {
    const messages = [
      { id: "u", role: "user", content: [{ type: "text", text: "Build it" }] },
      { id: "a1", role: "assistant", content: [call("1", "read"), done("1", "read")] },
      {
        id: "a2",
        role: "assistant",
        content: [{ type: "text", text: " " }, call("2", "make"), done("2", "make")],
      },
      {
        id: "a3",
        role: "assistant",
        content: [{ type: "text", text: "Made it." }, call("3", "try")],
      },
    ] as AgentControllerMessage[];
    const blocks = transcriptBlocks(messages, key);
    expect(blocks.map((b) => b.kind)).toEqual(["user", "steps", "parts", "steps"]);
    const first = blocks[1];
    expect(first.kind === "steps" && first.calls.map((c) => c.id)).toEqual(["1", "2"]);
  });

  test("a plan, a question or a picture keeps its own surface", () => {
    const messages = [
      { id: "a", role: "assistant", content: [call("1", "read"), call("2", "submit_plan")] },
    ] as AgentControllerMessage[];
    expect(transcriptBlocks(messages, key).map((b) => b.kind)).toEqual(["steps", "parts"]);
  });
});

describe("the steps", () => {
  test("the same step done again in a row shows once, with a count", () => {
    const results = new Map([
      ["1", { result: {} }],
      ["2", { result: {} }],
      ["3", { result: {} }],
    ]);
    const rows = stepRows(
      [
        { id: "1", name: "list", args: {} },
        { id: "2", name: "list", args: {} },
        { id: "3", name: "make", args: {} },
      ],
      results,
      words,
    );
    expect(rows.map((r) => [r.line.title, r.times])).toEqual([
      ["Doing list", 2],
      ["Doing make", 1],
    ]);
  });

  test("folded once done, opening to the list on a click", () => {
    const results = new Map([
      ["1", { result: {} }],
      ["2", { isError: true, result: "No room left." }],
    ]);
    render(
      <TurnSteps
        calls={[
          { id: "1", name: "read", args: {} },
          { id: "2", name: "make", args: {} },
        ]}
        results={results}
        describe={words}
        live={false}
      />,
    );
    const toggle = screen.getByRole("button", { name: "Worked through 2 steps, 1 did not work" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Doing read")).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByText("Doing read")).toBeTruthy();
    expect(screen.getByText("No room left.")).toBeTruthy();
  });

  test("open while the agent works, naming the step under way", () => {
    render(
      <TurnSteps
        calls={[
          { id: "1", name: "read", args: {} },
          { id: "2", name: "make", args: {} },
        ]}
        results={new Map([["1", { result: {} }]])}
        describe={words}
        live
      />,
    );
    expect(screen.getByRole("button").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button").textContent).toBe("Doing make…");
  });
});
