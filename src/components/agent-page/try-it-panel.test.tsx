import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, test, vi } from "vitest";

const sent: string[] = [];

// Stands in for the real chat, which brings markdown, code, diagram and maths drawing. It
// draws the host's empty state, handing it a `send` that records what was sent.
vi.mock("@/components/chat-panel/chat-panel", () => ({
  ChatPanel: ({
    placeholder,
    empty,
  }: {
    placeholder?: string;
    empty?: (send: (text: string) => void) => ReactNode;
  }) => (
    <div>
      {empty?.((text) => sent.push(text))}
      <textarea aria-label="Chat" placeholder={placeholder} />
    </div>
  ),
}));

import { TryItPanel, tryStarters } from "./try-it-panel";
import { renderInApp } from "@/test/render";

describe("the Try It panel", () => {
  test("shows a placeholder while the chat's own code loads, then the chat", async () => {
    // Inside a team, as the app shell has it (the chat sends files to the team's bucket).
    const { container } = renderInApp(
      <TryItPanel published={1} hasDraft focus={{ kind: "try" }} onFocus={() => {}} />,
    );
    expect(container.querySelector("[data-chat-loading]")).not.toBeNull();
    expect(await screen.findByRole("textbox", { name: "Chat" })).toBeInTheDocument();
    expect(container.querySelector("[data-chat-loading]")).toBeNull();
  });

  test("offers things to try, with the team's own skills, and sends the one picked", async () => {
    sent.length = 0;
    renderInApp(
      <TryItPanel
        published={2}
        hasDraft
        skills={["hook-ideas"]}
        focus={{ kind: "try" }}
        onFocus={() => {}}
      />,
    );
    expect(await screen.findByRole("heading", { name: "Try your changes" })).toBeInTheDocument();
    const starters = screen.getByRole("list", { name: "Things to ask" });
    expect(starters).toHaveTextContent("Use hook-ideas");
    await userEvent.setup().click(screen.getByRole("button", { name: /Use hook-ideas/ }));
    expect(sent).toEqual(["Show me how you would use your hook-ideas skill on my newest upload."]);
  });

  test("asked to make a skill, it says how and offers nothing to try", async () => {
    renderInApp(
      <TryItPanel published={null} hasDraft={false} focus={{ kind: "make" }} onFocus={() => {}} />,
    );
    expect(await screen.findByRole("heading", { name: "Make a skill" })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Things to ask" })).toBeNull();
  });

  test("offers at most two of the team's skills", () => {
    const labels = tryStarters(["a", "b", "c"]).map((starter) => starter.label);
    expect(labels.filter((label) => label.startsWith("Use "))).toEqual(["Use a", "Use b"]);
  });
});
