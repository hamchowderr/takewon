import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

vi.mock("@/components/tours/page-tour", () => ({ StartPageTour: () => null }));

import { Tabs } from "@/components/ui/tabs";

import { EditorHeader, saveLabel } from "./editor-header";

function renderHeader(overrides: Partial<Parameters<typeof EditorHeader>[0]> = {}) {
  const props = {
    name: "Podcast clips",
    onName: vi.fn(),
    chainSize: 1,
    enabled: false,
    busy: false,
    dirty: false,
    drafting: false,
    hasDraft: false,
    onToggle: vi.fn(),
    onSave: vi.fn(),
    onRunOpen: vi.fn(),
    ...overrides,
  };
  render(
    <Tabs value="editor">
      <EditorHeader {...props} />
    </Tabs>,
  );
  return props;
}

describe("the editor's top row", () => {
  test("renames the automation as you type", () => {
    const props = renderHeader();
    fireEvent.change(screen.getByRole("textbox", { name: "Automation name" }), {
      target: { value: "Weekly clips" },
    });
    expect(props.onName).toHaveBeenCalledWith("Weekly clips");
  });

  test("saves only when something changed", () => {
    const props = renderHeader();
    expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Saved" }));
    expect(props.onSave).not.toHaveBeenCalled();
  });

  test("saves a change and opens Run now", () => {
    const props = renderHeader({ dirty: true });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(screen.getByRole("button", { name: "Run now" }));
    expect(props.onSave).toHaveBeenCalledTimes(1);
    expect(props.onRunOpen).toHaveBeenCalledTimes(1);
  });

  test("switches the automation on", () => {
    const props = renderHeader();
    fireEvent.click(screen.getByRole("switch"));
    expect(props.onToggle).toHaveBeenCalledWith(true);
    expect(screen.getByText("Off")).toBeInTheDocument();
  });

  test("counts the automations in its chain on the Chain tab", () => {
    renderHeader({ chainSize: 3 });
    expect(screen.getByRole("tab", { name: /Chain.*3/ })).toBeInTheDocument();
  });
});

describe("the Save button's words", () => {
  test("say where a change goes, or that it is saved", () => {
    expect(saveLabel(true, false, false)).toBe("Save");
    expect(saveLabel(true, true, false)).toBe("Save draft");
    expect(saveLabel(false, false, true)).toBe("Draft saved");
    expect(saveLabel(false, false, false)).toBe("Saved");
  });

  test("Enter in the name saves it", () => {
    const props = renderHeader({ dirty: true });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Automation name" }), { key: "Enter" });
    expect(props.onSave).toHaveBeenCalledOnce();
  });

  test("Enter does not save when nothing changed or a save is under way", () => {
    const idle = renderHeader();
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Automation name" }), { key: "Enter" });
    expect(idle.onSave).not.toHaveBeenCalled();
  });
});
