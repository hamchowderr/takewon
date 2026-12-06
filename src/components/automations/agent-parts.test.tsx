import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Brain, Film, History } from "lucide-react";
import { describe, expect, test, vi } from "vitest";

import { renderInApp } from "@/test/render";

import {
  AGENT_WIDTH,
  AgentParts,
  AgentPartsContext,
  agentCircles,
  partCentres,
  partLine,
} from "./agent-parts";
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
      tools: [
        TRIM,
        { ...TRIM, name: "trim_2" },
        { ...TRIM, name: "trim_3" },
        { ...TRIM, name: "t4" },
      ],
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

  test("each part hangs from its labelled point by a dashed curve, the row centred under the box", () => {
    const { container } = render(
      <AgentParts
        nodeId="agent_1"
        input={{ prompt: "Write.", memory: true, tools: [TRIM, { ...TRIM, name: "trim_2" }] }}
      />,
    );
    expect(container.textContent).toContain("ModelMemoryTools");
    const lines = [...container.querySelectorAll("path[data-part-line]")];
    expect(lines.map((line) => line.getAttribute("data-part-line"))).toEqual([
      "model",
      "memory",
      "tool-0",
      "tool-1",
    ]);
    for (const line of lines) {
      expect(line).toHaveAttribute("stroke-dasharray", "5 6");
      expect(line).toHaveAttribute("vector-effect", "non-scaling-stroke");
    }
    // Both tools leave from the Tools point; the model and memory from their own.
    const starts = lines.map((line) => line.getAttribute("d")?.split(" ")[1]);
    expect(starts).toEqual(["36", "88", "140", "140"]);

    const centres = partCentres(4);
    expect((centres[0] + centres[3]) / 2).toBe(AGENT_WIDTH / 2);
    expect(centres[1] - centres[0]).toBe(76);
    expect(partLine(36, 10)).toMatch(/^M 36 \d+ C 36 \d+, 10 \d+, 10 \d+$/);
  });

  test("a tool shows the icon and colour of the step it runs; the model and memory their own", () => {
    const look = vi.fn(() => ({ icon: Film, tint: "text-sky-600" }));
    const circles = agentCircles({ prompt: "Write.", memory: true, tools: [TRIM] }, look);
    expect(look).toHaveBeenCalledWith("step:video-trim");
    expect(circles[2]).toMatchObject({ icon: Film, tint: "text-sky-600" });
    expect(circles[0].icon).toBe(Brain);
    expect(circles[1].icon).toBe(History);
  });

  test("pointing at a part darkens its line only", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <AgentPartsContext value={vi.fn()}>
        <AgentParts nodeId="agent_1" input={{ prompt: "Write.", memory: true }} />
      </AgentPartsContext>,
    );
    const line = (key: string) => container.querySelector(`[data-part-line="${key}"]`);
    const rest = line("model")?.getAttribute("stroke");
    await user.hover(screen.getByRole("button", { name: /^Memory:/ }));
    expect(line("memory")?.getAttribute("stroke")).not.toBe(rest);
    expect(line("model")?.getAttribute("stroke")).toBe(rest);
    await user.unhover(screen.getByRole("button", { name: /^Memory:/ }));
    expect(line("memory")?.getAttribute("stroke")).toBe(rest);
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
