import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, test, vi } from "vitest";

const sent: string[] = [];

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));

// Stands in for the real chat: it draws the host's empty state with a `send` that records.
vi.mock("@/components/chat-panel/chat-panel", () => ({
  ChatPanel: ({
    placeholder,
    empty,
    actions,
  }: {
    placeholder?: string;
    empty?: (send: (text: string) => void) => ReactNode;
    actions?: ReactNode;
  }) => (
    <div>
      {actions}
      {empty?.((text) => sent.push(text))}
      <textarea aria-label="Chat" placeholder={placeholder} />
    </div>
  ),
}));

import { AgentPanel, panelStarters } from "./agent-panel";
import { renderInApp } from "@/test/render";

describe("the agent side panel", () => {
  test("away from an automation it offers team questions as rows and sends the one picked", async () => {
    sent.length = 0;
    renderInApp(<AgentPanel onAutomation={false} onClose={() => {}} />);
    expect(screen.getByRole("heading", { name: "What should run by itself?" })).toBeVisible();
    const starters = screen.getByRole("list", { name: "Things to ask" });
    expect(starters).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: /What do I have\?/ }));
    expect(sent).toEqual(["List my automations and say which are switched on."]);
    expect(screen.getByRole("textbox", { name: "Chat" })).toHaveAttribute(
      "placeholder",
      "Describe an automation",
    );
  });

  test("on an automation it offers to explain, check or change that automation", () => {
    renderInApp(<AgentPanel onAutomation onClose={() => {}} />);
    expect(screen.getByRole("heading", { name: "Change this automation" })).toBeVisible();
    expect(panelStarters(true).map((s) => s.label)).toEqual([
      "Explain this automation",
      "Check it for problems",
      "Add captions to every clip",
    ]);
  });

  test("closes from its own button", async () => {
    const onClose = vi.fn();
    renderInApp(<AgentPanel onAutomation={false} onClose={onClose} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Close the agent" }));
    expect(onClose).toHaveBeenCalled();
  });
});
