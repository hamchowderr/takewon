import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import { AppearanceTrigger } from "./appearance-trigger";

test("the palette says whether the panel is open and toggles it", async () => {
  const onToggle = vi.fn();
  const { rerender } = render(
    <TooltipProvider>
      <AppearanceTrigger open={false} onToggle={onToggle} />
    </TooltipProvider>,
  );
  const button = screen.getByRole("button", { name: "Appearance" });
  expect(button).toHaveAttribute("aria-expanded", "false");
  expect(button).toHaveAttribute("aria-controls", "appearance-panel");
  await userEvent.click(button);
  expect(onToggle).toHaveBeenCalled();
  rerender(
    <TooltipProvider>
      <AppearanceTrigger open onToggle={onToggle} />
    </TooltipProvider>,
  );
  expect(button).toHaveAttribute("aria-expanded", "true");
});
