import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { actionTypesByGroup } from "@takewon/automation-core";
import { describe, expect, test, vi } from "vitest";

import { nodeTitle } from "@/lib/automations";
import { renderInApp } from "@/test/render";

import { nodeLook } from "./flow-nodes";
import { NodePanel } from "./node-panel";

type PanelNode = Parameters<typeof NodePanel>[0]["node"];

function panel(input: Record<string, unknown>) {
  const onChange = vi.fn();
  renderInApp(
    <NodePanel
      node={{ id: "agent_1", kind: "agent", input } as PanelNode}
      before={[]}
      startGivesFile
      filled={{}}
      brand={{}}
      music={[]}
      onChange={onChange}
      onRemove={vi.fn()}
    />,
  );
  return onChange;
}

describe("the Agent step's panel", () => {
  test("asks for the job and saves what is typed", async () => {
    const user = userEvent.setup();
    const onChange = panel({});
    expect(screen.getAllByText("Agent").length).toBeGreaterThan(0);
    await user.type(screen.getByRole("textbox", { name: "Prompt" }), "W");
    expect(onChange).toHaveBeenLastCalledWith({ input: { prompt: "W" } });
    await user.type(screen.getByRole("textbox", { name: "Rules for this step" }), "N");
    expect(onChange).toHaveBeenLastCalledWith({ input: { instructions: "N" } });
  });

  test("says how later steps read a text answer", () => {
    panel({ prompt: "Write a post." });
    expect(screen.getByText(/Later steps can use its answer: text\./)).toBeVisible();
    expect(screen.getByText(/The files it was given go on/)).toBeVisible();
  });

  test("picking files says only the picked ones go on", () => {
    panel({ prompt: "Pick one.", answer: "pick-files" });
    expect(screen.getByText(/use its answers: picked and why\./)).toBeVisible();
    expect(screen.getByText(/Only the files it picks go on/)).toBeVisible();
  });

  test("choosing Fields starts one field to fill in", async () => {
    const user = userEvent.setup();
    const onChange = panel({ prompt: "Write a post." });
    await user.click(screen.getByRole("radio", { name: "Fields" }));
    expect(onChange).toHaveBeenLastCalledWith({
      input: {
        prompt: "Write a post.",
        answer: "fields",
        fields: [{ name: "", description: "", type: "text" }],
      },
    });
  });

  test("edits, adds and removes answer fields", async () => {
    const user = userEvent.setup();
    const fields = [{ name: "post", description: "The post", type: "text" }];
    const onChange = panel({ prompt: "Write a post.", answer: "fields", fields });
    expect(screen.getByText(/use its answer: post\./)).toBeVisible();
    await user.type(screen.getByRole("textbox", { name: "Field 1 name" }), "s");
    expect(onChange).toHaveBeenLastCalledWith({
      input: {
        prompt: "Write a post.",
        answer: "fields",
        fields: [{ name: "posts", description: "The post", type: "text" }],
      },
    });
    await user.click(screen.getByRole("button", { name: /Add field/ }));
    expect(onChange.mock.lastCall?.[0].input.fields).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Remove field 1 (post)" }));
    expect(onChange.mock.lastCall?.[0].input.fields).toEqual([]);
  });

  test("keeps the fallback model and the turn limit under More options", async () => {
    const user = userEvent.setup();
    const onChange = panel({ prompt: "Write a post." });
    expect(screen.queryByRole("textbox", { name: "Most turns in one run" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "More options" }));
    const turns = screen.getByRole("textbox", { name: "Most turns in one run" });
    await user.clear(turns);
    await user.type(turns, "4");
    expect(onChange).toHaveBeenLastCalledWith({ input: { prompt: "Write a post.", maxRounds: 4 } });
    expect(screen.getByRole("combobox", { name: "If your team's model fails" })).toBeVisible();
  });

  test("says what is wrong with a field", () => {
    panel({
      prompt: "Write a post.",
      answer: "fields",
      fields: [{ name: "Post Text", description: "The post", type: "text" }],
    });
    expect(screen.getByText(/needs a name in lowercase letters/)).toBeVisible();
  });

  test("its box on the canvas says what it answers with, or that it needs a prompt", () => {
    expect(nodeLook({ kind: "agent", input: {} }).kind).toBe("Needs a prompt");
    expect(nodeLook({ kind: "agent", input: { prompt: "x" } }).kind).toBe("Answers in text");
    expect(nodeLook({ kind: "agent", input: { prompt: "x", answer: "yes-no" } }).kind).toBe(
      "Answers yes or no",
    );
    expect(nodeLook({ kind: "agent", input: { prompt: "x", answer: "pick-files" } }).kind).toBe(
      "Picks files",
    );
    expect(
      nodeLook({
        kind: "agent",
        input: { prompt: "x", answer: "fields", fields: [{ name: "a", description: "b" }] },
      }).kind,
    ).toBe("Answers in 1 field");
    expect(nodeTitle({ kind: "agent" })).toBe("Agent");
  });

  test("is offered in the step list under Logic", () => {
    const logic = actionTypesByGroup().find((group) => group.group === "logic");
    expect(logic?.types.map((type) => type.type)).toContain("agent");
  });
});
