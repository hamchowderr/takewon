import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { actionTypesByGroup } from "@takewon/automation-core";
import { describe, expect, test, vi } from "vitest";

import { nodeTitle } from "@/lib/automations";
import { api } from "@convex/_generated/api";

import { answerQuery } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { NodePanel } from "./node-panel";
import { nodeLook } from "./node-look";

type PanelNode = Parameters<typeof NodePanel>[0]["node"];

function panel(input: Record<string, unknown>, before: PanelNode[] = []) {
  const onChange = vi.fn();
  renderInApp(
    <NodePanel
      node={{ id: "agent_1", kind: "agent", input } as PanelNode}
      automationId="automation_1"
      before={before}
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
    await user.type(screen.getByRole("textbox", { name: "Rules for This Step" }), "N");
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
    await user.click(screen.getByRole("button", { name: /Add Field/ }));
    expect(onChange.mock.lastCall?.[0].input.fields).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Remove field 1 (post)" }));
    expect(onChange.mock.lastCall?.[0].input.fields).toEqual([]);
  });

  test("works once per file until it is set to once for all", async () => {
    const user = userEvent.setup();
    const onChange = panel({ prompt: "Write a post." });
    expect(screen.getByRole("radio", { name: "Once per File" })).toBeChecked();
    expect(
      screen.getByText(/each gets its own answer and goes on with it, 3 at a time/),
    ).toBeVisible();
    await user.click(screen.getByRole("radio", { name: "Once for All" }));
    expect(onChange).toHaveBeenLastCalledWith({ input: { prompt: "Write a post.", files: "all" } });
  });

  test("going back to once per file leaves no setting behind", async () => {
    const user = userEvent.setup();
    const onChange = panel({ prompt: "Write a post.", files: "all" });
    expect(screen.getByText(/one answer for all of them together/)).toBeVisible();
    await user.click(screen.getByRole("radio", { name: "Once per File" }));
    expect(onChange).toHaveBeenLastCalledWith({ input: { prompt: "Write a post." } });
  });

  test("remembering between runs is off until it is switched on", async () => {
    const user = userEvent.setup();
    const onChange = panel({ prompt: "Write a post." });
    const memory = screen.getByRole("switch", { name: "Remember Between Runs" });
    expect(memory).not.toBeChecked();
    await user.click(memory);
    expect(onChange).toHaveBeenLastCalledWith({ input: { prompt: "Write a post.", memory: true } });
  });

  test("switching memory off leaves no setting behind", async () => {
    const user = userEvent.setup();
    const onChange = panel({ prompt: "Write a post.", memory: true });
    const memory = screen.getByRole("switch", { name: "Remember Between Runs" });
    expect(memory).toBeChecked();
    await user.click(memory);
    expect(onChange).toHaveBeenLastCalledWith({ input: { prompt: "Write a post." } });
  });

  test("keeps the fallback model and the turn limit under More options", async () => {
    const user = userEvent.setup();
    const onChange = panel({ prompt: "Write a post." });
    expect(screen.queryByRole("textbox", { name: "Most Turns in One Run" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "More options" }));
    const turns = screen.getByRole("textbox", { name: "Most Turns in One Run" });
    await user.clear(turns);
    await user.type(turns, "4");
    expect(onChange).toHaveBeenLastCalledWith({ input: { prompt: "Write a post.", maxRounds: 4 } });
    expect(screen.getByRole("combobox", { name: "Fallback Model" })).toBeVisible();
  });

  test("Insert Data puts a placeholder where the cursor is, with the last run's values", async () => {
    answerQuery(api.automations.insertData.lastRun, {
      trigger: { file_url: "https://x/talk.mp4", "body.title": "Episode 4" },
      run: { "client.name": "Northwind Talks", "run.automation": "Weekly clips" },
      steps: { trim: { urls: "1 file" } },
    });
    const user = userEvent.setup();
    const onChange = panel({ prompt: "Write for ." }, [
      { id: "trim", kind: "step", stepId: "video-trim", input: {} } as PanelNode,
    ]);
    const box = screen.getByRole("textbox", { name: "Prompt" }) as HTMLTextAreaElement;
    await user.click(screen.getByRole("button", { name: "Insert Data" }));
    expect(screen.getByText(/Values from the latest runs and tests/)).toBeVisible();
    expect(screen.getByRole("region", { name: /trim/i })).toBeVisible();
    box.setSelectionRange(10, 10);
    await user.click(screen.getByRole("button", { name: /Who It Is For\s*Northwind Talks/ }));
    expect(onChange).toHaveBeenLastCalledWith({ input: { prompt: "Write for {{client.name}}." } });
    expect(screen.getByRole("button", { name: /Title\s*Episode 4/ })).toBeVisible();
  });

  test("reads a prompt with placeholders back in plain words", () => {
    answerQuery(api.automations.insertData.lastRun, null);
    panel({ prompt: "Write for {{client.name}}." });
    expect(screen.getByText("Write for [Who It Is For].")).toBeVisible();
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
