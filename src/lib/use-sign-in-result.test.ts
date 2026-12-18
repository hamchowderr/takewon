import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { useSignInResult } from "./use-sign-in-result";

// Coming back to Settings from a service's sign-in.

const RESULTS = {
  connected: { ok: true, text: "Your Zoom is connected" },
  refused: { ok: false, text: "Zoom did not finish signing you in. Try again." },
};

afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.clearAllMocks();
});

describe("a sign-in result in the address", () => {
  test("is said once, then taken out of the address", () => {
    window.history.replaceState(null, "", "/settings?tab=apps&zoom=connected");
    renderHook(() => useSignInResult("zoom", RESULTS));
    expect(toast.success).toHaveBeenCalledWith("Your Zoom is connected");
    expect(window.location.search).toBe("?tab=apps");
  });

  test("an unknown result is said as a refusal; another service's is left alone", () => {
    window.history.replaceState(null, "", "/settings?zoom=what");
    renderHook(() => useSignInResult("zoom", RESULTS));
    expect(toast.error).toHaveBeenCalledWith(RESULTS.refused.text);

    window.history.replaceState(null, "", "/settings?dropbox=connected");
    renderHook(() => useSignInResult("zoom", RESULTS));
    expect(toast.success).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?dropbox=connected");
  });
});
