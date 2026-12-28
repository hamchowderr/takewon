import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

vi.mock("@/components/tours/page-tour", () => ({ StartPageTour: () => null }));

import { Tabs } from "@/components/ui/tabs";

import { EditorHeader } from "./editor-header";

function renderHeader(overrides: Partial<Parameters<typeof EditorHeader>[0]> = {}) {
  const props = {
    name: "Podcast clips",
    onName: vi.fn(),
    chainSize: 1,
    enabled: false,
    busy: false,
    status: "saved" as const,
    onToggle: vi.fn(),
    onSaveNow: vi.fn(),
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

  test("says whether the changes are kept yet, with no Save button", () => {
    renderHeader({ status: "saving" });
    expect(screen.getByRole("status")).toHaveTextContent("Saving…");
    expect(screen.queryByRole("button", { name: /^Save/ })).not.toBeInTheDocument();
  });

  test("a failed save can be tried again", () => {
    const props = renderHeader({ status: "failed" });
    expect(screen.getByRole("status")).toHaveTextContent("Not saved");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(props.onSaveNow).toHaveBeenCalledOnce();
  });

  test("opens Run now", () => {
    const props = renderHeader();
    fireEvent.click(screen.getByRole("button", { name: "Run now" }));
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

describe("Enter in the name", () => {
  test("saves it straight away", () => {
    const props = renderHeader({ status: "saving" });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Automation name" }), { key: "Enter" });
    expect(props.onSaveNow).toHaveBeenCalledOnce();
  });

  test("does nothing when it is already saved", () => {
    const props = renderHeader();
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Automation name" }), { key: "Enter" });
    expect(props.onSaveNow).not.toHaveBeenCalled();
  });

  test("shows a draft as saved", () => {
    renderHeader({ status: "draft-saved" });
    expect(screen.getByRole("status")).toHaveTextContent("Draft saved");
  });
});
