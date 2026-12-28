import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { LeaveDialog } from "./leave-dialog";

function renderDialog(overrides: Partial<Parameters<typeof LeaveDialog>[0]> = {}) {
  const props = {
    open: true,
    drafting: false,
    busy: false,
    onStay: vi.fn(),
    onDiscard: vi.fn(),
    onSave: vi.fn(),
    ...overrides,
  };
  render(<LeaveDialog {...props} />);
  return props;
}

describe("the question asked on the way out of the editor", () => {
  test("saves and leaves", () => {
    const props = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Save and leave" }));
    expect(props.onSave).toHaveBeenCalledOnce();
    expect(props.onDiscard).not.toHaveBeenCalled();
  });

  test("leaves without saving", () => {
    const props = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Leave without saving" }));
    expect(props.onDiscard).toHaveBeenCalledOnce();
    expect(props.onSave).not.toHaveBeenCalled();
  });

  test("stays to keep editing", () => {
    const props = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(props.onStay).toHaveBeenCalled();
    expect(props.onSave).not.toHaveBeenCalled();
  });

  test("saves to the draft when the automation is on", () => {
    renderDialog({ drafting: true });
    expect(screen.getByRole("button", { name: "Save draft and leave" })).toBeVisible();
    expect(screen.getByText(/live version keeps running until you publish/)).toBeVisible();
  });

  test("cannot be pressed twice while saving", () => {
    renderDialog({ busy: true });
    expect(screen.getByRole("button", { name: "Save and leave" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Leave without saving" })).toBeDisabled();
  });
});
