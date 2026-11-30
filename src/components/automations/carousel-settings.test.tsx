import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { renderInApp } from "@/test/render";

import { LayoutPicker } from "./carousel-settings";
import { NodePanel } from "./node-panel";

function panel(input: Record<string, unknown> = {}) {
  const onChange = vi.fn();
  renderInApp(
    <NodePanel
      node={{ id: "carousel", kind: "carousel", input, position: { x: 0, y: 0 } } as never}
      before={[]}
      startGivesFile
      filled={{}}
      brand={{}}
      music={[]}
      onChange={onChange}
      onRemove={vi.fn()}
    />,
  );
  return onChange;
}

describe("the Carousel From A Video step's settings", () => {
  test("shows the look, how many slides, the size and the last slide, with what AI is used for", () => {
    panel();
    expect(screen.getAllByText("Carousel From A Video").length).toBeGreaterThan(0);
    const picked = screen.getByRole("radio", { checked: true });
    expect(picked).toHaveAccessibleName(/Headline/);
    expect(screen.getAllByRole("radio")).toHaveLength(6);
    expect(screen.getByText(/Big bold words on your brand colour/)).toBeInTheDocument();
    expect((screen.getByLabelText("Slides") as HTMLInputElement).value).toBe("7");
    expect(screen.getByLabelText("Size")).toHaveTextContent(/4:5/);
    expect((screen.getByLabelText("Last slide") as HTMLInputElement).value).toBe("Follow for more");
    expect(screen.getByText(/checked against the transcript word for word/)).toBeInTheDocument();
  });

  test("saves the look and the last slide", () => {
    const onChange = panel({ count: 5 });
    fireEvent.click(screen.getByRole("radio", { name: /Full Bleed/ }));
    expect(onChange).toHaveBeenLastCalledWith({ input: { count: 5, layout: "full-bleed" } });
    fireEvent.change(screen.getByLabelText("Last slide"), { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith({ input: { count: 5, cta: "" } });
  });
});

describe("the layout picker", () => {
  test("shows each look as its first slide and says which is picked", () => {
    const onChange = vi.fn();
    renderInApp(<LayoutPicker value="notebook" onChange={onChange} />);
    const notebook = screen.getByRole("radio", { name: /Notebook/ });
    expect(notebook).toHaveAttribute("aria-checked", "true");
    expect(notebook.querySelector("img")).toHaveAttribute("src", "/carousel-layouts/notebook.webp");
    fireEvent.click(screen.getByRole("radio", { name: /Minimal Dark/ }));
    expect(onChange).toHaveBeenCalledWith("minimal-dark");
  });
});
