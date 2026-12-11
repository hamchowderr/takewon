import { act, fireEvent, screen } from "@testing-library/react";
import { type Edge, type Node, Position, ReactFlow, ReactFlowProvider } from "@xyflow/react";
import { describe, expect, test, vi } from "vitest";

import { renderInApp } from "@/test/render";

// Whether the person asked their system for less motion; motion/react reads it.
const motion = vi.hoisted(() => ({ still: false }));
vi.mock("motion/react", async (original) => ({
  ...(await original<typeof import("motion/react")>()),
  useReducedMotion: () => motion.still,
}));

import { edgeTypes } from "./flow-edge";
import { flowEdge } from "./flow-layout";
import { InsertOnEdgeContext } from "./flow-edge";
import { linePath } from "./flow-edge";
import { runLineColour } from "./flow-edge";
import { lineTone } from "./flow-edge";

// Two plain boxes with their handles already measured, so React Flow draws the line
// between them without a browser laying the page out.
function box(id: string, x: number): Node {
  return {
    id,
    position: { x, y: 0 },
    data: {},
    width: 80,
    height: 80,
    handles: [
      { type: "target", position: Position.Left, x: -5, y: 35, width: 10, height: 10 },
      { type: "source", position: Position.Right, x: 75, y: 35, width: 10, height: 10 },
    ],
  };
}

function showLine({
  insert,
  edge = {},
  onDelete = () => {},
}: {
  insert?: (source: string, target: string) => void;
  edge?: Partial<Edge>;
  onDelete?: (ids: string[]) => void;
}) {
  const flow = (
    <ReactFlowProvider>
      <div style={{ width: 800, height: 400 }}>
        <ReactFlow
          nodes={[box("a", 0), box("b", 300)]}
          edges={[{ ...flowEdge({ id: "a>b", source: "a", target: "b" }), ...edge }]}
          edgeTypes={edgeTypes}
          onDelete={({ edges }) => onDelete(edges.map((line) => line.id))}
        />
      </div>
    </ReactFlowProvider>
  );
  const { container } = renderInApp(
    insert ? <InsertOnEdgeContext value={insert}>{flow}</InsertOnEdgeContext> : flow,
  );
  const line = container.querySelector('[data-line="a>b"]');
  if (!line) throw new Error("The line was not drawn.");
  return line;
}

describe("the path a line takes", () => {
  const ends = { sourcePosition: Position.Right, targetPosition: Position.Left };

  test("a line to a step further right is one curve", () => {
    const path = linePath({ ...ends, sourceX: 0, sourceY: 0, targetX: 300, targetY: 0 });
    expect(path.segments).toHaveLength(1);
    expect(path.labelX).toBe(150);
  });

  test("a line back to a step on the left goes below both, never through them", () => {
    const path = linePath({ ...ends, sourceX: 400, sourceY: 0, targetX: 100, targetY: 60 });
    expect(path.segments).toHaveLength(2);
    expect(path.labelX).toBe(250);
    expect(path.labelY).toBeGreaterThan(60 + 100);
  });

  test("a line from a step's bottom is never rerouted", () => {
    const path = linePath({
      sourcePosition: Position.Bottom,
      targetPosition: Position.Left,
      sourceX: 400,
      sourceY: 0,
      targetX: 100,
      targetY: 200,
    });
    expect(path.segments).toHaveLength(1);
  });
});

describe("a line in the editor", () => {
  test("shows no buttons until the pointer is on it", () => {
    showLine({ insert: () => {} });
    expect(screen.queryByRole("button", { name: "Add a step here" })).toBeNull();
  });

  test("pointing at it offers to add a step there or remove it", async () => {
    const insert = vi.fn();
    const onDelete = vi.fn();
    const line = showLine({ insert, onDelete });
    fireEvent.pointerEnter(line);
    fireEvent.click(await screen.findByRole("button", { name: "Add a step here" }));
    expect(insert).toHaveBeenCalledWith("a", "b");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove this line" }));
    });
    expect(onDelete).toHaveBeenCalledWith(["a>b"]);
  });

  test("its buttons wait a moment after the pointer leaves, so they can be reached", async () => {
    vi.useFakeTimers();
    try {
      const line = showLine({ insert: () => {} });
      fireEvent.pointerEnter(line);
      fireEvent.pointerLeave(line);
      const toolbar = screen.getByRole("group", { name: "Line from a step to a step" });
      fireEvent.pointerEnter(toolbar);
      act(() => vi.advanceTimersByTime(1000));
      expect(screen.getByRole("button", { name: "Add a step here" })).toBeTruthy();
      fireEvent.pointerLeave(toolbar);
      act(() => vi.advanceTimersByTime(1000));
      expect(screen.queryByRole("button", { name: "Add a step here" })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  test("a chosen line shows its buttons, which matters on a touch screen", () => {
    showLine({ insert: () => {}, edge: { selected: true } });
    expect(screen.getByRole("button", { name: "Add a step here" })).toBeTruthy();
  });

  test("a line that cannot be removed offers only to add a step", () => {
    const line = showLine({ insert: () => {}, edge: { deletable: false } });
    fireEvent.pointerEnter(line);
    expect(screen.getByRole("button", { name: "Add a step here" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove this line" })).toBeNull();
  });
});

describe("lines on a run", () => {
  const stroke = (line: Element) =>
    (line.querySelector("path.react-flow__edge-path") as SVGPathElement).style.stroke;

  test("a line files went along is the colour of a finished step, with its count", () => {
    const line = showLine({ edge: { data: { passed: 3 } } });
    expect(stroke(line)).toContain("emerald-600");
    expect(screen.getByText("3 files")).toBeTruthy();
  });

  test("its arrow takes the same colour, lighter in dark mode", () => {
    expect(runLineColour({ running: true, passed: 2 }, false)).toBe("var(--primary)");
    expect(runLineColour({ passed: 2 }, false)).toContain("emerald-600");
    expect(runLineColour({ passed: 2 }, true)).toContain("emerald-400");
    expect(runLineColour({ passed: 0 }, false)).toBeUndefined();
  });

  test("a line nothing has gone along yet keeps the plain colour", () => {
    const line = showLine({});
    expect(stroke(line)).toBe("");
  });

  test("the line into a working step has a dot going along it", () => {
    const line = showLine({ edge: { data: { running: true } } });
    expect(stroke(line)).toBe("var(--primary)");
    expect(line.querySelector("circle[data-dot] animateMotion")).not.toBeNull();
  });

  test("with less motion asked for, the line keeps its colour but no dot moves", () => {
    motion.still = true;
    try {
      const line = showLine({ edge: { data: { running: true } } });
      expect(stroke(line)).toBe("var(--primary)");
      expect(line.querySelector("circle[data-dot]")).toBeNull();
    } finally {
      motion.still = false;
    }
  });
});

test("on a run, pointing at a line offers nothing", () => {
  const line = showLine({});
  fireEvent.pointerEnter(line);
  expect(screen.queryByRole("group", { name: /^Line from / })).toBeNull();
});

describe("a line's own colour", () => {
  test("a failing way is dashed red, whatever else is true", () => {
    expect(lineTone({ failing: true, running: true, pointed: true }, false)).toEqual({
      stroke: "var(--destructive)",
      strokeDasharray: "6 5",
    });
  });

  test("on a run it takes the run's colour, over the hover tone", () => {
    expect(lineTone({ failing: false, running: true, pointed: true }, false)).toEqual({
      stroke: "var(--primary)",
    });
  });

  test("a plain line takes the hover tone only while pointed at", () => {
    expect(lineTone({ failing: false, pointed: false }, false)).toEqual({});
    expect(lineTone({ failing: false, pointed: true }, false).stroke).toBeTruthy();
  });
});
