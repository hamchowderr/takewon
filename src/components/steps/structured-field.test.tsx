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
