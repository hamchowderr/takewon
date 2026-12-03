import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { FlowStrip } from "./flow-strip";

const chain = (length: number) => ({
  nodes: Array.from({ length }, (_, n) => ({
    id: `s${n}`,
    kind: "step" as const,
    stepId: "video-thumbnail",
    input: {},
    position: { x: n * 320, y: 0 },
  })),
  edges: Array.from({ length: length - 1 }, (_, n) => ({
    id: `s${n}>s${n + 1}`,
    source: `s${n}`,
    target: `s${n + 1}`,
  })),
});

describe("the flow strip", () => {
  test("draws every step when there is no limit", () => {
    render(<FlowStrip trigger={{ kind: "webhook" }} {...chain(8)} size="sm" />);
    expect(screen.queryByTestId("flow-strip-more")).toBeNull();
  });

  test("counts the steps past the limit in one last tile", () => {
    render(<FlowStrip trigger={{ kind: "webhook" }} {...chain(8)} size="sm" maxColumns={5} />);
    const more = screen.getByTestId("flow-strip-more");
    expect(more.textContent).toBe("+3");
    expect(more.getAttribute("title")).toBe("3 more steps");
    // The picture still names every step for screen readers.
    expect(screen.getByRole("img").getAttribute("aria-label")?.split(", then ")).toHaveLength(9);
  });

  test("leaves short chains as they are", () => {
    render(<FlowStrip trigger={{ kind: "webhook" }} {...chain(3)} size="sm" maxColumns={5} />);
    expect(screen.queryByTestId("flow-strip-more")).toBeNull();
  });

  test("in one row, steps side by side show as one tile with how many sit together", () => {
    // Three shapes made side by side from one upload, as Every Shape From One Upload does.
    const side = (id: string) => ({
      id,
      kind: "step" as const,
      stepId: "video-thumbnail",
      input: {},
      position: { x: 0, y: 0 },
    });
    const { container } = render(
      <FlowStrip
        trigger={{ kind: "webhook" }}
        nodes={[side("a"), side("b"), side("c")]}
        edges={[]}
        size="sm"
        oneRow
      />,
    );
    const together = container.querySelectorAll("[data-together]");
    expect(together).toHaveLength(1);
    expect(together[0].textContent).toBe("×3");
    // Only one tile is drawn for the three, so the strip stays one tile tall.
    expect(container.querySelectorAll("[title]")).toHaveLength(2);
    expect(screen.getByRole("img").getAttribute("aria-label")?.split(", then ")).toHaveLength(4);
  });
});
