import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { answerQuery, mutationOf } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { OneDriveSend } from "./onedrive-send";

const AUTOMATION = "a1" as Id<"automations">;
const off = {
  on: false,
  canSwitch: true,
  account: "Jordan Lee",
  mine: true,
  folder: "/takewon/Weekly shorts",
};

describe("Send to OneDrive on an automation", () => {
  test("is not shown until someone has connected OneDrive", () => {
    answerQuery(api.integrations.oneDriveSend.forAutomation, null);
    renderInApp(<OneDriveSend automationId={AUTOMATION} />);
    expect(screen.queryByText("Send to OneDrive")).toBeNull();
  });

  test("switches on, then the folder can be changed in place", async () => {
    answerQuery(api.integrations.oneDriveSend.forAutomation, off);
    const set = mutationOf(api.integrations.oneDriveSend.setSend);
    const { rerender } = renderInApp(<OneDriveSend automationId={AUTOMATION} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("switch", { name: "Send finished files to OneDrive" }));
    expect(set).toHaveBeenCalledWith({ automationId: AUTOMATION, on: true });

    answerQuery(api.integrations.oneDriveSend.forAutomation, { ...off, on: true });
    rerender(<OneDriveSend automationId={AUTOMATION} />);
    await user.click(screen.getByRole("button", { name: "/takewon/Weekly shorts" }));
    const input = screen.getByRole("textbox", { name: "OneDrive folder for finished files" });
    await user.clear(input);
    await user.type(input, "/Clients/Acme{Enter}");
    await waitFor(() =>
      expect(set).toHaveBeenLastCalledWith({
        automationId: AUTOMATION,
        on: true,
        folder: "/Clients/Acme",
      }),
    );
  });

  test("someone else's OneDrive: the folder is shown but only its owner changes it", () => {
    answerQuery(api.integrations.oneDriveSend.forAutomation, {
      ...off,
      on: true,
      mine: false,
      canSwitch: false,
    });
    renderInApp(<OneDriveSend automationId={AUTOMATION} />);
    expect(screen.getByRole("switch")).toBeDisabled();
    expect(screen.getByRole("button", { name: "/takewon/Weekly shorts" })).toBeDisabled();
  });
});
