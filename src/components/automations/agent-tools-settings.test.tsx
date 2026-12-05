import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, test, vi } from "vitest";

import { renderInApp } from "@/test/render";

import { AgentTools } from "./agent-tools-settings";

type Input = Record<string, unknown>;

/** The Tools field over a node that keeps what it is given, as the panel does. */
function tools(input: Input = {}) {
  const saved = vi.fn();
  function Harness() {
    const [now, setNow] = useState<Input>(input);
    return (
      <AgentTools
        node={{ id: "agent_1", kind: "agent", input: now }}
        onChange={(next) => {
          saved(next);
          setNow(next);
        }}
      />
    );
  }
  renderInApp(<Harness />);
  return saved;
}

const trim = {
  type: "step:video-trim",
  name: "trim_video",
  whenToUse: "Cut the start or end off a video.",
  fixed: {},
  decides: [],
  maxUses: 3,
  askFirst: false,
};

describe("the Agent step's tools", () => {
  test("adds a step as a tool named after it and opens it", async () => {
    const user = userEvent.setup();
    const saved = tools();
    expect(screen.queryByRole("list", { name: "Tools" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Add Tool" }));
    await user.type(await screen.findByPlaceholderText("Find a step"), "Trim video");
    await user.click(screen.getByRole("option", { name: "Trim video" }));
    const added = (saved.mock.lastCall?.[0] as { tools: (typeof trim)[] }).tools;
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      type: "step:video-trim",
      name: "trim_video",
      fixed: {},
      decides: [],
      maxUses: 3,
      askFirst: false,
    });
    expect(added[0].whenToUse).not.toBe("");
    expect(screen.getByRole("textbox", { name: "Name the Agent Sees" })).toHaveValue("trim_video");
    expect(screen.getByText(/It works on a file that reached this step/)).toBeVisible();
  });

  test("a second tool for the same step gets a name of its own", async () => {
    const user = userEvent.setup();
    const saved = tools({ tools: [trim] });
    await user.click(screen.getByRole("button", { name: "Add Tool" }));
    await user.type(await screen.findByPlaceholderText("Find a step"), "Trim video");
    await user.click(screen.getByRole("option", { name: "Trim video" }));
    const names = (saved.mock.lastCall?.[0] as { tools: (typeof trim)[] }).tools.map(
      (tool) => tool.name,
    );
    expect(names).toEqual(["trim_video", "trim_video_2"]);
  });

  test("hands a setting to the agent and back, and fixes a value", async () => {
    const user = userEvent.setup();
    const saved = tools({ tools: [trim] });
    await user.click(screen.getByRole("button", { name: /Trim video/ }));
    await user.click(screen.getByRole("button", { name: /More Settings/ }));
    const start = screen.getByRole("radiogroup", { name: /^Start/ });
    await user.click(within(start).getByRole("radio", { name: "Agent Decides" }));
    expect(saved).toHaveBeenLastCalledWith({ tools: [{ ...trim, decides: ["start"] }] });
    expect(screen.getByText(/The agent decides Start\./)).toBeVisible();
    await user.click(within(start).getByRole("radio", { name: "Fixed" }));
    expect(saved).toHaveBeenLastCalledWith({ tools: [trim] });
    await user.type(screen.getByRole("textbox", { name: /^End/ }), "5");
    expect(saved).toHaveBeenLastCalledWith({ tools: [{ ...trim, fixed: { end: "5" } }] });
  });

  test("changes when to use it, the most uses, and removes the tool", async () => {
    const user = userEvent.setup();
    const saved = tools({ tools: [trim] });
    await user.click(screen.getByRole("button", { name: /Trim video/ }));
    await user.type(screen.getByRole("textbox", { name: "When to Use It" }), "!");
    expect(saved).toHaveBeenLastCalledWith({
      tools: [{ ...trim, whenToUse: `${trim.whenToUse}!` }],
    });
    const uses = screen.getByRole("textbox", { name: "Most Uses in One Run" });
    await user.clear(uses);
    await user.type(uses, "5");
    expect(saved).toHaveBeenLastCalledWith({
      tools: [{ ...trim, whenToUse: `${trim.whenToUse}!`, maxUses: 5 }],
    });
    expect(screen.getByText(/Up to 5 times a run/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Remove Tool" }));
    expect(saved).toHaveBeenLastCalledWith({});
  });

  test("turns on Ask a Person First", async () => {
    const user = userEvent.setup();
    const saved = tools({ tools: [trim] });
    await user.click(screen.getByRole("button", { name: /Trim video/ }));
    const ask = screen.getByRole("switch", { name: "Ask a Person First" });
    expect(ask).not.toBeChecked();
    await user.click(ask);
    expect((saved.mock.lastCall?.[0] as { tools: (typeof trim)[] }).tools[0].askFirst).toBe(true);
    expect(screen.getByRole("switch", { name: "Ask a Person First" })).toBeChecked();
  });

  test("a setting already set shows without opening More Settings", async () => {
    const user = userEvent.setup();
    tools({ tools: [{ ...trim, decides: ["start"] }] });
    await user.click(screen.getByRole("button", { name: /Trim video/ }));
    expect(screen.getByRole("radiogroup", { name: /^Start/ })).toBeVisible();
    expect(screen.queryByRole("radiogroup", { name: /^End/ })).toBeNull();
  });

  test("says what is wrong with a tool's name", async () => {
    tools({ tools: [{ ...trim, name: "Trim It" }] });
    expect(screen.getByText(/name/i, { selector: "[data-slot=field-error]" })).toBeVisible();
  });
});
