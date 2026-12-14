import { screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

// Stands in for the real chat, which brings markdown, code, diagram and maths drawing.
vi.mock("@/components/chat-panel/chat-panel", () => ({
  ChatPanel: ({ placeholder }: { placeholder?: string }) => (
    <textarea aria-label="Chat" placeholder={placeholder} />
  ),
}));

import { TryItPanel } from "./try-it-panel";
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
});
