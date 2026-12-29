import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";

import { windowWidth } from "@/test/media";
import { renderInApp } from "@/test/render";

import { SelectedPanel } from "./selected-panel";

vi.mock("./step-settings", () => ({ StepSettings: () => <p>Crop to vertical settings</p> }));
vi.mock("./trigger-panel", () => ({ TriggerPanel: () => <p>New upload settings</p> }));

type Props = Parameters<typeof SelectedPanel>[0];

function setUp() {
  const nodes = [
    { id: "crop", type: "step", selected: true },
    { id: "cut", type: "step", selected: false },
  ];
  const setNodes = vi.fn();
  const editor = {
    setNodes,
    tests: {},
    triggers: [],
    several: false,
  } as unknown as Props["editor"];
  const automation = { _id: "a1", name: "Weekly Clips" } as unknown as Props["automation"];
  const selected = { id: "crop", type: "step", data: {} } as unknown as Props["selected"];
  renderInApp(<SelectedPanel editor={editor} automation={automation} selected={selected} />);
  return { nodes, setNodes };
}

test("on a phone a chosen step's settings rise into view, and Done lets go of the step", async () => {
  windowWidth(390);
  const { nodes, setNodes } = setUp();
  const sheet = screen.getByRole("dialog", { name: "Step settings" });
  expect(sheet).toContainElement(screen.getByText("Crop to vertical settings"));
  expect(screen.getByRole("complementary", { name: "Settings for this step" })).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Done" }));
  const letGo = setNodes.mock.calls[0][0] as (current: typeof nodes) => typeof nodes;
  expect(letGo(nodes).every((node) => !node.selected)).toBe(true);
});

test("on a wide screen they take the column beside the canvas", () => {
  windowWidth(1440);
  setUp();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("complementary", { name: "Settings for this step" })).toContainElement(
    screen.getByText("Crop to vertical settings"),
  );
});
