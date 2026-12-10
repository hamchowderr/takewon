import { fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, test, vi } from "vitest";

import { pickerGroups } from "@/lib/step-picker";

import { StepPalette } from "./step-palette";

function renderPalette(search = "") {
  const props = {
    searchRef: createRef<HTMLInputElement>(),
    search,
    onSearch: vi.fn(),
    onClose: vi.fn(),
    onAddTrigger: vi.fn(),
    onAddNode: vi.fn(),
  };
  render(<StepPalette {...props} />);
  return props;
}

describe("the list of steps to add", () => {
  test("adds the step that is clicked", () => {
    const props = renderPalette();
    const first = pickerGroups()[0].types[0];
    fireEvent.click(screen.getAllByRole("button", { name: first.title })[0]);
    expect(props.onAddNode).toHaveBeenCalledWith(first.type);
  });

  test("offers another trigger, and only when the search fits it", () => {
    const props = renderPalette();
    fireEvent.click(screen.getByRole("button", { name: "Another trigger" }));
    expect(props.onAddTrigger).toHaveBeenCalledTimes(1);
  });

  test("shows only the steps that match the search", () => {
    const step = pickerGroups()[0].types[0];
    renderPalette(step.title.toUpperCase());
    expect(screen.getAllByRole("button", { name: step.title }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Another trigger" })).not.toBeInTheDocument();
  });

  test("passes on what is typed and closes", () => {
    const props = renderPalette();
    fireEvent.change(screen.getByRole("textbox", { name: "Search steps" }), {
      target: { value: "caption" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Close the list of steps" }));
    expect(props.onSearch).toHaveBeenCalledWith("caption");
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});
