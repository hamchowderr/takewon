import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, test, vi } from "vitest";
import { DateTimePicker } from "./date-time-picker";

function Harness({ start = "", onChange }: { start?: string; onChange: (v: string) => void }) {
  const [value, setValue] = useState(start);
  return (
    <DateTimePicker
      label="Send at"
      value={value}
      onChange={(v) => {
        setValue(v);
        onChange(v);
      }}
    />
  );
}

describe("the date and time picker", () => {
  test("shows the day on the button and the time in the field", () => {
    render(<DateTimePicker label="When" value="2027-05-27T14:05" onChange={() => {}} />);
    const group = screen.getByRole("group", { name: "When" });
    expect(within(group).getByRole("button", { name: "May 27th, 2027" })).toBeInTheDocument();
    expect(within(group).getByLabelText("Time")).toHaveValue("14:05");
  });

  test("a day picked first gets the default time, and a new time keeps the day", async () => {
    const onChange = vi.fn();
    const year = new Date().getFullYear() + 1;
    render(<Harness onChange={onChange} />);
    const group = screen.getByRole("group", { name: "Send at" });
    const user = userEvent.setup();
    await user.click(within(group).getByRole("button", { name: "Pick a day" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Choose the Year" }), String(year));
    await user.selectOptions(screen.getByRole("combobox", { name: "Choose the Month" }), "3");
    await user.click(screen.getByRole("button", { name: new RegExp(`April 9th, ${year}`) }));
    expect(onChange).toHaveBeenLastCalledWith(`${year}-04-09T09:00`);
    fireEvent.change(within(group).getByLabelText("Time"), { target: { value: "17:45" } });
    expect(onChange).toHaveBeenLastCalledWith(`${year}-04-09T17:45`);
  });

  test("a time chosen before any day is kept for the day picked next", async () => {
    const onChange = vi.fn();
    const year = new Date().getFullYear() + 1;
    render(<Harness onChange={onChange} />);
    const group = screen.getByRole("group", { name: "Send at" });
    fireEvent.change(within(group).getByLabelText("Time"), { target: { value: "08:15" } });
    expect(onChange).not.toHaveBeenCalled();
    const user = userEvent.setup();
    await user.click(within(group).getByRole("button", { name: "Pick a day" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Choose the Year" }), String(year));
    await user.selectOptions(screen.getByRole("combobox", { name: "Choose the Month" }), "0");
    await user.click(screen.getByRole("button", { name: new RegExp(`January 5th, ${year}`) }));
    expect(onChange).toHaveBeenLastCalledWith(`${year}-01-05T08:15`);
  });
});
