import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { RunsList } from "./runs-list";

const NOW = Date.now();

describe("an automation's Runs tab", () => {
  test("lists runs as separate rows named by the day and time they started", () => {
    answerQuery(api.automations.runs.listForAutomation, [
      {
        _id: "r1",
        startedAt: NOW - 60_000,
        finishedAt: NOW - 38_000,
        status: "done",
        triggerKind: "manual",
        retries: 0,
      },
      {
        _id: "r2",
        startedAt: NOW - 90 * 60_000,
        finishedAt: NOW - 80 * 60_000,
        status: "failed",
        triggerKind: "webhook",
        error: "The toolkit stopped answering",
        retries: 1,
      },
    ]);
    renderInApp(<RunsList automationId={"a1" as Id<"automations">} />);
    const list = screen.getByRole("list", { name: "Runs of this automation" });
    // Rows apart from each other, like every other list, not one block of lines.
    expect(list).toHaveClass("gap-2");
    const first = list.querySelector("[data-run='r1']") as HTMLElement;
    expect(within(first).getByRole("link").textContent).toMatch(
      /^(Today|Yesterday) at \d{1,2}:\d{2} [AP]M$/,
    );
    expect(first).toHaveTextContent("Took 22s");
    expect(first).not.toHaveTextContent(/ago|last week/);
    const second = list.querySelector("[data-run='r2']") as HTMLElement;
    expect(second).toHaveTextContent("Tried again once");
    expect(within(second).getByText("Failed")).toBeInTheDocument();
  });
});
