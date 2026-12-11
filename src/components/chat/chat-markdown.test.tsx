// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import { appHref, ChatLink, ChatLinkProvider } from "./chat-markdown";

afterEach(cleanup);

describe("which links in an answer stay in the app", () => {
  const origin = "https://app.takewon.com";

  test("a path stays as it is", () => {
    expect(appHref("/automations/123?tab=runs", origin)).toBe("/automations/123?tab=runs");
  });

  test("a link to the same site becomes its path", () => {
    expect(appHref("https://app.takewon.com/library?q=a#top", origin)).toBe("/library?q=a#top");
  });

  test("another site, or a protocol-relative link, leaves the app", () => {
    expect(appHref("https://example.com/page", origin)).toBeNull();
    expect(appHref("//example.com/page", origin)).toBeNull();
  });
});

describe("a link in an answer", () => {
  test("to another site opens in a new tab", () => {
    render(<ChatLink href="https://example.com/">Example</ChatLink>);
    const link = screen.getByRole("link", { name: "Example" });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  test("still being written is not a link yet", () => {
    const { container } = render(<ChatLink href="streamdown:incomplete-link">Half</ChatLink>);
    expect(screen.queryByRole("link")).toBeNull();
    expect(container.querySelector("[data-incomplete]")?.textContent).toBe("Half");
  });

  test("to a place in the app tells the panel it was followed", async () => {
    const onNavigate = vi.fn();
    render(
      <ChatLinkProvider onNavigate={onNavigate}>
        <ChatLink href="/automations">Automations</ChatLink>
      </ChatLinkProvider>,
    );
    const link = screen.getByRole("link", { name: "Automations" });
    expect(link.getAttribute("target")).toBeNull();
    await userEvent.click(link);
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });
});
