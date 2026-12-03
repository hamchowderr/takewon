import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { isStaleVersion, PageError } from "./page-error";

/** When a page breaks, the app (often opened from the Home Screen, with no address bar) offers a way back. */

describe("a page that breaks", () => {
  const reload = vi.fn();
  beforeEach(() => {
    sessionStorage.clear();
    reload.mockReset();
    vi.stubGlobal("location", { ...window.location, reload });
  });
  afterEach(() => vi.unstubAllGlobals());

  test("offers Try again and Reload", () => {
    const reset = vi.fn();
    render(<PageError error={new Error("boom")} reset={reset} />);
    expect(screen.getByRole("alert").textContent).toContain("This page didn't load");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(reload).toHaveBeenCalledOnce();
  });

  test("after a new version goes out, reloads itself once to pick it up, and never loops", () => {
    const stale = Object.assign(new Error("Loading chunk 42 failed."), { name: "ChunkLoadError" });
    expect(isStaleVersion(stale)).toBe(true);
    expect(isStaleVersion(new Error("boom"))).toBe(false);

    const { unmount } = render(<PageError error={stale} reset={() => {}} />);
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.getByRole("alert").textContent).toContain("A new version is out");
    unmount();

    render(<PageError error={stale} reset={() => {}} />);
    expect(reload).toHaveBeenCalledOnce();
  });
});
