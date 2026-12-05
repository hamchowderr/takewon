import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { renderInApp } from "@/test/render";

import { AgentParts, AgentPartsContext, agentCircles } from "./agent-parts";
import { NodePanel } from "./node-panel";

const TRIM = {
  type: "step:video-trim",
  name: "trim_video",
  whenToUse: "Use it to trim video.",
  fixed: {},
  decides: [],
  maxUses: 3,
  askFirst: false,
};

describe("the Agent step's parts on the canvas", () => {
  test("shows the model, memory and tools in n8n's order, faint where nothing is set", () => {
    const bare = agentCircles({ prompt: "Write." });
    expect(bare.map(({ label, empty }) => [label, Boolean(empty)])).toEqual([
      ["Model", false],
      ["Memory", true],
      ["Tool", true],
    ]);

    const full = agentCircles({
      prompt: "Write.",
      memory: true,
      fallbackModel: "anthropic/claude-haiku-5-5",
      tools: [TRIM, { ...TRIM, name: "trim_2" }, { ...TRIM, name: "trim_3" }, { ...TRIM, name: "t4" }],
    });
    expect(full.map(({ label }) => label)).toEqual([
      "Model",
      "Memory",
      "Trim video",
      "Trim video",
      "Trim video",
      "1 more",
    ]);
    expect(full[0].title).toMatch(/then .* if it fails/);
    expect(full[1].empty).toBeUndefined();
  });

  test("on a run's canvas the parts are only shown", () => {
    render(<AgentParts nodeId="agent_1" input={{ prompt: "Write.", memory: true }} />);
    const list = screen.getByRole("list", { name: "What this agent uses" });
    expect(within(list).queryAllByRole("button")).toHaveLength(0);
    expect(within(list).getByText("Memory")).toBeVisible();
  });

  test("in the editor each part opens its setting", async () => {
    const user = userEvent.setup();
    const pick = vi.fn();
    render(
      <AgentPartsContext value={pick}>
        <AgentParts nodeId="agent_1" input={{ prompt: "Write.", tools: [TRIM] }} />
      </AgentPartsContext>,
    );
    await user.click(screen.getByRole("button", { name: /^Memory:/ }));
    expect(pick).toHaveBeenLastCalledWith("agent_1", { part: "memory" });
    await user.click(screen.getByRole("button", { name: /^Trim video:/ }));
    expect(pick).toHaveBeenLastCalledWith("agent_1", { part: "tools", tool: 0 });
    await user.click(screen.getByRole("button", { name: /^Model:/ }));
    expect(pick).toHaveBeenLastCalledWith("agent_1", { part: "model" });
  });
});

type PanelNode = Parameters<typeof NodePanel>[0]["node"];

function panel(input: Record<string, unknown>, show: Parameters<typeof NodePanel>[0]["show"]) {
  renderInApp(
    <NodePanel
      node={{ id: "agent_1", kind: "agent", input } as PanelNode}
      automationId="automation_1"
      before={[]}
      startGivesFile
      filled={{}}
      brand={{}}
      music={[]}
      onChange={vi.fn()}
      onRemove={vi.fn()}
      show={show}
    />,
  );
}

describe("the panel opened from a part", () => {
  test("the model opens More options at the fallback model", async () => {
    panel({ prompt: "Write." }, { part: "model", at: 1 });
    const fallback = await screen.findByRole("combobox", { name: "Fallback Model" });
    expect(fallback).toBeVisible();
    await vi.waitFor(() => expect(fallback).toHaveFocus());
  });

  test("the memory goes to its switch", async () => {
    panel({ prompt: "Write." }, { part: "memory", at: 1 });
    const memory = screen.getByRole("switch", { name: "Remember Between Runs" });
    await vi.waitFor(() => expect(memory).toHaveFocus());
  });

  test("a tool opens that tool", async () => {
    panel({ prompt: "Write.", tools: [TRIM] }, { part: "tools", tool: 0, at: 1 });
    expect(screen.getByRole("button", { name: /Trim video/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByRole("textbox", { name: "Name the Agent Sees" })).toBeVisible();
  });
});
