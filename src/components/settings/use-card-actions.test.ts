import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { useCardActions } from "./use-card-actions";

// The buttons on an integration card in Settings.

afterEach(() => vi.clearAllMocks());

describe("a card's actions", () => {
  test("one runs at a time, says when it is done, and says plainly when it fails", async () => {
    const { result } = renderHook(() => useCardActions());
    let finish = () => {};
    let running: Promise<void> = Promise.resolve();
    act(() => {
      running = result.current.run(
        "disconnect",
        () => new Promise<void>((done) => (finish = done)),
        "Your Zoom is disconnected",
      );
    });
    expect(result.current.busy).toBe("disconnect");
    await act(async () => {
      finish();
      await running;
    });
    expect(result.current.busy).toBeNull();
    expect(toast.success).toHaveBeenCalledWith("Your Zoom is disconnected");

    await act(() => result.current.run("past", () => Promise.reject(new Error("boom"))));
    expect(toast.error).toHaveBeenCalledWith("That did not work. Try again.");
    expect(result.current.busy).toBeNull();
  });

  test("a sign-in that cannot be opened says so and frees the buttons", async () => {
    const { result } = renderHook(() => useCardActions());
    await act(() =>
      result.current.openSignIn(
        "connect",
        () => Promise.reject(new Error("offline")),
        "Zoom could not be opened. Try again.",
      ),
    );
    expect(toast.error).toHaveBeenCalledWith("Zoom could not be opened. Try again.");
    expect(result.current.busy).toBeNull();
  });
});
