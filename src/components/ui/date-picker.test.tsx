import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { DatePicker } from "./date-picker";

describe("the date picker", () => {
  test("picks a day in a later year and closes", async () => {
    const onChange = vi.fn();
    const year = new Date().getFullYear() + 2;
    render(<DatePicker id="day" value={undefined} onChange={onChange} placeholder="Pick a day" />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Pick a day" }));
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Choose the Year" }),
      String(year),
    );
    await user.selectOptions(screen.getByRole("combobox", { name: "Choose the Month" }), "2");
    await user.click(screen.getByRole("button", { name: new RegExp(`March 31st, ${year}`) }));
    expect(onChange).toHaveBeenCalledWith(new Date(year, 2, 31));
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  test("shows the chosen day on its button", () => {
    render(<DatePicker value={new Date(2027, 4, 27)} onChange={() => {}} />);
    expect(screen.getByRole("button", { name: "May 27th, 2027" })).toBeInTheDocument();
  });
});
