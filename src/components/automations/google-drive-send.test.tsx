import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { answerQuery, mutationOf } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { GoogleDriveSend } from "./google-drive-send";

const AUTOMATION = "a1" as Id<"automations">;
const off = {
  on: false,
  canSwitch: true,
  account: "Jordan Lee",
  mine: true,
  folder: "takewon/Weekly shorts",
};

describe("Send to Google Drive on an automation", () => {
  test("is not shown until someone has connected Google Drive", () => {
    answerQuery(api.integrations.googleDriveSend.forAutomation, null);
    renderInApp(<GoogleDriveSend automationId={AUTOMATION} />);
    expect(screen.queryByText("Send to Google Drive")).toBeNull();
  });

  test("switches on and then shows the folder files go to", async () => {
    answerQuery(api.integrations.googleDriveSend.forAutomation, off);
    const set = mutationOf(api.integrations.googleDriveSend.setSend);
    const { rerender } = renderInApp(<GoogleDriveSend automationId={AUTOMATION} />);
    expect(screen.queryByText("takewon/Weekly shorts")).toBeNull();
    await userEvent
      .setup()
      .click(screen.getByRole("switch", { name: "Send finished files to Google Drive" }));
    expect(set).toHaveBeenCalledWith({ automationId: AUTOMATION, on: true });
    answerQuery(api.integrations.googleDriveSend.forAutomation, { ...off, on: true });
    rerender(<GoogleDriveSend automationId={AUTOMATION} />);
    expect(screen.getByText("takewon/Weekly shorts")).toBeInTheDocument();
  });

  test("someone else's Drive: only they can switch it off", () => {
    answerQuery(api.integrations.googleDriveSend.forAutomation, {
      ...off,
      on: true,
      mine: false,
      canSwitch: false,
    });
    renderInApp(<GoogleDriveSend automationId={AUTOMATION} />);
    expect(screen.getByRole("switch")).toBeDisabled();
    expect(screen.getByText("takewon/Weekly shorts")).toHaveAttribute(
      "title",
      "Goes to Jordan Lee's Google Drive.",
    );
  });
});
