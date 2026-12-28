import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { useLeaveGuard } from "./use-leave-guard";

function Links({ dirty, onLeave }: { dirty: boolean; onLeave: (to: string | null) => void }) {
  const { leavingTo } = useLeaveGuard(dirty);
  onLeave(leavingTo);
  return (
    <nav>
      {/* A plain link: the guard reads the address from the page, whatever drew the link. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/automations">Automations</a>
      <a href="/library" target="_blank" rel="noreferrer">
        Library in a new tab
      </a>
      <a href="https://example.com/help">Help</a>
      <a href={window.location.pathname}>This page</a>
    </nav>
  );
}

/** Clicks a link the way a person does and says whether the browser would follow it. */
function click(name: string, init: MouseEventInit = {}) {
  const link = screen.getByRole("link", { name });
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
  link.dispatchEvent(event);
  return !event.defaultPrevented;
}

afterEach(() => vi.restoreAllMocks());

describe("leaving the editor with unsaved changes", () => {
  test("holds a link inside the app and keeps where it was going", () => {
    let leavingTo: string | null = null;
    render(<Links dirty onLeave={(to) => (leavingTo = to)} />);
    let followed = true;
    act(() => {
      followed = click("Automations");
    });
    expect(followed).toBe(false);
    expect(leavingTo).toBe("/automations");
  });

  test("lets every link through once the changes are saved", () => {
    let leavingTo: string | null = null;
    render(<Links dirty={false} onLeave={(to) => (leavingTo = to)} />);
    // jsdom does not navigate, so a followed link only shows as a click left alone.
    expect(click("Automations")).toBe(true);
    expect(leavingTo).toBeNull();
  });

  test("leaves new tabs, other sites, the same page and modified clicks alone", () => {
    let leavingTo: string | null = null;
    render(<Links dirty onLeave={(to) => (leavingTo = to)} />);
    expect(click("Library in a new tab")).toBe(true);
    expect(click("Help")).toBe(true);
    expect(click("This page")).toBe(true);
    expect(click("Automations", { ctrlKey: true })).toBe(true);
    expect(click("Automations", { metaKey: true })).toBe(true);
    expect(leavingTo).toBeNull();
  });

  test("asks the browser to warn before a reload or a closed tab", () => {
    const { rerender } = renderHook(({ dirty }) => useLeaveGuard(dirty), {
      initialProps: { dirty: true },
    });
    const warned = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(warned);
    expect(warned.defaultPrevented).toBe(true);

    rerender({ dirty: false });
    const quiet = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(quiet);
    expect(quiet.defaultPrevented).toBe(false);
  });

  test("staying forgets where it was going", () => {
    const { result } = renderHook(() => useLeaveGuard(true));
    render(<a href="/runs">Runs</a>);
    act(() => void fireEvent.click(screen.getByRole("link", { name: "Runs" })));
    expect(result.current.leavingTo).toBe("/runs");
    act(() => result.current.stay());
    expect(result.current.leavingTo).toBeNull();
  });
});
