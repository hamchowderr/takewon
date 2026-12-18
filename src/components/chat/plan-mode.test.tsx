// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import { PlanModeToggle, usePlanMode } from "./plan-mode";

afterEach(cleanup);

describe("Plan mode", () => {
  test("the toggle says whether it is on", async () => {
    const onToggle = vi.fn();
    const { rerender } = render(<PlanModeToggle on={false} onToggle={onToggle} />, {
      wrapper: TooltipProvider,
    });
    const button = screen.getByRole("button", { name: /plan/i });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
    rerender(<PlanModeToggle on onToggle={onToggle} />);
    expect(screen.getByRole("button", { name: /plan/i }).getAttribute("aria-pressed")).toBe("true");
  });

  test("asks for plan mode once switched on", () => {
    const { result } = renderHook(() => usePlanMode(null));
    expect(result.current.mode).toBe("chat");
    act(() => result.current.toggle());
    expect(result.current.on).toBe(true);
    expect(result.current.mode).toBe("plan");
  });

  test("goes back off when the agent switches to Chat to carry a plan out", () => {
    const { result, rerender } = renderHook(({ mode }) => usePlanMode(mode), {
      initialProps: { mode: "plan" as string | null },
    });
    act(() => result.current.toggle());
    expect(result.current.on).toBe(true);
    rerender({ mode: "chat" });
    expect(result.current.on).toBe(false);
  });
});
