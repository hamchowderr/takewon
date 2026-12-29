import { fireEvent, screen } from "@testing-library/react";
import { type SettingSchema } from "@takewon/automation-core";
import { describe, expect, test, vi } from "vitest";

import { renderInApp } from "@/test/render";

import { placeholderOf, StructuredField } from "./structured-field";

describe("the hint in an empty setting box", () => {
  const plain = { type: "string" } as SettingSchema;
  test("a time, then a colour, then the default, then a link", () => {
    expect(placeholderOf(plain, { time: true, colour: true })).toBe("0:00");
    expect(placeholderOf(plain, { time: false, colour: true })).toBe("#FFFFFF");
    expect(placeholderOf({ ...plain, default: 4 }, { time: false, colour: false })).toBe("4");
    expect(placeholderOf({ ...plain, format: "uri" }, { time: false, colour: false })).toBe(
      "https://",
    );
    expect(placeholderOf(plain, { time: false, colour: false })).toBeUndefined();
  });
});

describe("a colour inside a group setting", () => {
  test("the colour picker fills the box in capitals", () => {
    const onChange = vi.fn();
    const schema = {
      type: "object",
      properties: { text_color: { type: "string" } },
    } as SettingSchema;
    renderInApp(
      <StructuredField schema={schema} name="style" value="" onChange={onChange} id="style" />,
    );
    const picker = screen.getByLabelText(/^Pick /);
    fireEvent.input(picker, { target: { value: "#12ab34" } });
    expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining("#12AB34"));
  });
});

describe("caption styling", () => {
  const schema = {
    type: "object",
    properties: {
      line_color: { type: "string" },
      word_color: { type: "string" },
      all_caps: { type: "boolean" },
      max_words_per_line: { type: "integer" },
      font_size: { type: "integer" },
      position: { type: "string", enum: ["bottom_center", "top_center"] },
      outline_width: { type: "integer" },
    },
  } as SettingSchema;

  test("its parts come in sections, closed until opened, with what is set counted", async () => {
    const onChange = vi.fn();
    renderInApp(
      <StructuredField
        schema={schema}
        name="settings"
        value={JSON.stringify({ line_color: "#FFFFFF", word_color: "#FFCC00" })}
        onChange={onChange}
        id="settings"
      />,
    );
    const sections = screen.getAllByRole("button").map((button) => button.textContent);
    expect(sections).toEqual([
      "Words",
      "Lettering",
      "Colours2 set",
      "Place On Screen",
      "Outline And Shadow",
    ]);
    // Closed: no raw boxes until a section is opened.
    expect(screen.queryByLabelText("Font size")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Lettering" }));
    fireEvent.change(await screen.findByLabelText("Font size"), { target: { value: "64" } });
    expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining('"font_size":64'));
  });

  test("a group with parts of one kind stays one plain grid", () => {
    const plain = {
      type: "object",
      properties: { line_color: { type: "string" }, word_color: { type: "string" } },
    } as SettingSchema;
    renderInApp(
      <StructuredField schema={plain} name="style" value="" onChange={vi.fn()} id="style" />,
    );
    expect(screen.queryByRole("button", { name: "Colours" })).toBeNull();
    expect(screen.getByText("Line color")).toBeVisible();
  });
});
