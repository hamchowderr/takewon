import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { JobResult } from "./job-result";

const NOW = Date.now();

function done(outputs: string[]) {
  return {
    _id: "j1",
    _creationTime: NOW - 60_000,
    stepId: "media.metadata",
    status: "done",
    outputs,
    result: { duration: 12.5, width: 1920 },
    startedAt: NOW - 60_000,
    finishedAt: NOW - 48_000,
  };
}

describe("a finished job's returned data", () => {
  test("shows open when the job made no files", () => {
    answerQuery(api.automations.jobs.get, done([]));
    renderInApp(<JobResult jobId={"j1" as Id<"jobs">} />);
    expect(screen.getByRole("button", { name: "Returned Data" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByText(/"width": 1920/)).toBeVisible();
  });

  test("stays closed beside the files until asked for, and closes again", async () => {
    answerQuery(api.automations.jobs.get, done(["https://example.test/a.jpg"]));
    renderInApp(<JobResult jobId={"j1" as Id<"jobs">} />);
    const toggle = screen.getByRole("button", { name: "Returned Data" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/"width": 1920/)).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(toggle);
    expect(screen.getByText(/"width": 1920/)).toBeVisible();
    await user.click(toggle);
    expect(screen.queryByText(/"width": 1920/)).not.toBeInTheDocument();
  });
});
