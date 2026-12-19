import { api } from "@convex/_generated/api";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { answerQuery, mutationOf, place, replaced } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { JobsView } from "./jobs-view";

const NOW = Date.now();

function job(id: string, over: Record<string, unknown> = {}) {
  return {
    _id: id,
    _creationTime: NOW - 5 * 60_000,
    stepId: "video.thumbnail",
    status: "done",
    input: { video_url: "https://example.test/a.mp4" },
    outputs: [{ url: "https://example.test/a.jpg" }, { url: "https://example.test/b.jpg" }],
    startedAt: NOW - 5 * 60_000,
    finishedAt: NOW - 5 * 60_000 + 12_000,
    ...over,
  };
}

describe("the Jobs page", () => {
  test("lists each job as a row with when it started, how long it took and what it made", () => {
    answerQuery(api.automations.jobs.list, [
      job("j1"),
      job("j2", { status: "failed", outputs: [] }),
    ]);
    renderInApp(<JobsView />);
    const first = document.querySelector("[data-job='j1']") as HTMLElement;
    expect(first).toHaveTextContent(/Started (Today|Yesterday) at \d{1,2}:\d{2} [AP]M/);
    expect(first).toHaveTextContent("Took 12s");
    expect(within(first).getByTitle("2 files made")).toBeInTheDocument();
    expect(within(first).getByText("Done")).toBeInTheDocument();
    const second = document.querySelector("[data-job='j2']") as HTMLElement;
    expect(within(second).getByText("Failed")).toBeInTheDocument();
    expect(within(second).queryByTitle(/files? made/)).not.toBeInTheDocument();
    expect(within(first).getByRole("button", { name: /More for the .* job/ })).toBeInTheDocument();
  });

  test("a job that has not started says why it is waiting", () => {
    answerQuery(api.automations.jobs.list, [
      job("j1", {
        status: "queued",
        outputs: [],
        startedAt: null,
        finishedAt: null,
        waiting: { reason: "turn", limit: 3 },
      }),
      job("j2", {
        status: "queued",
        outputs: [],
        startedAt: null,
        finishedAt: null,
        waiting: { reason: "own", limit: 1 },
      }),
      job("j3", {
        status: "queued",
        outputs: [],
        startedAt: null,
        finishedAt: null,
        waiting: { reason: "held", limit: 3 },
      }),
    ]);
    renderInApp(<JobsView />);
    expect(document.querySelector("[data-job='j1']")).toHaveTextContent(
      "Waiting its turn. Other teams' jobs are being processed, and this one is next in line for your team.",
    );
    expect(document.querySelector("[data-job='j2']")).toHaveTextContent(
      "Your team runs one job at a time, so this starts when the current one ends.",
    );
    expect(document.querySelector("[data-job='j3']")).toHaveTextContent(
      "Processing is busy right now, so jobs go through a few at a time until it catches up.",
    );
  });

  test("the details of a waiting job say why it waits", () => {
    const waiting = job("j1", {
      status: "queued",
      outputs: [],
      startedAt: null,
      finishedAt: null,
      waiting: { reason: "own", limit: 3 },
    });
    answerQuery(api.automations.jobs.list, [waiting]);
    answerQuery(api.automations.jobs.get, waiting);
    renderInApp(<JobsView />);
    fireEvent.click(screen.getByRole("button", { name: /job, started/ }));
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Your team runs 3 jobs at a time, so this starts when one of them ends.",
    );
  });

  test("a job's name opens its details", () => {
    answerQuery(api.automations.jobs.list, [job("j1")]);
    answerQuery(api.automations.jobs.get, null);
    renderInApp(<JobsView />);
    fireEvent.click(screen.getByRole("button", { name: /job, started/ }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Run this step again");
  });

  test("nothing run yet points to the steps", () => {
    answerQuery(api.automations.jobs.list, []);
    renderInApp(<JobsView />);
    expect(screen.getByRole("link", { name: "Browse steps" })).toHaveAttribute("href", "/steps");
  });

  test("shows steps run by hand at first, and Everything on asking, kept in the address", () => {
    place.pathname = "/jobs";
    answerQuery(api.automations.jobs.list, ({ show }: Record<string, unknown>) =>
      show === "all" ? [job("j1"), job("j2", { madeFor: "run", run: null })] : [job("j1")],
    );
    renderInApp(<JobsView />);
    expect(screen.getByRole("tab", { name: "Run By Hand" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText(/Steps you ran by hand/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Runs" })).toHaveAttribute("href", "/runs");
    expect(document.querySelector("[data-job='j2']")).toBeNull();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Everything" }));
    expect(replaced).toHaveBeenCalledWith("/jobs?show=all");
  });

  test("the Run By Hand and Everything tabs are a full finger tall on touch screens", () => {
    place.pathname = "/jobs";
    answerQuery(api.automations.jobs.list, [job("j1")]);
    renderInApp(<JobsView />);
    expect(screen.getByRole("tablist", { name: "Show" }).className).toContain(
      "pointer-coarse:group-data-horizontal/tabs:h-12",
    );
  });

  test("in Everything, a step an automation ran links to its run", () => {
    place.pathname = "/jobs";
    place.search = "show=all";
    answerQuery(api.automations.jobs.list, [
      job("j1", {
        madeFor: "run",
        run: { runId: "r1", automationId: "a1", automationName: "Weekly clips" },
      }),
      job("j2", { madeFor: "library", run: null }),
    ]);
    renderInApp(<JobsView />);
    const first = document.querySelector("[data-job='j1']") as HTMLElement;
    expect(
      within(first).getByRole("link", { name: "Part of a run of Weekly clips" }),
    ).toHaveAttribute("href", "/automations/a1/runs/r1");
    const second = document.querySelector("[data-job='j2']") as HTMLElement;
    expect(second).toHaveTextContent("Made for your Library");
  });

  test("a video from a pasted link is named by its platform, says why it failed, and is tried again", async () => {
    const url = "https://www.youtube.com/watch?v=abc";
    const failed = job("j3", {
      stepId: "media-download",
      status: "failed",
      outputs: [],
      error:
        "The site asks for a sign-in before it shares this video. Add your browser's cookies in Site Sign-Ins, then try again.",
      link: { url, site: "YouTube" },
    });
    answerQuery(api.automations.jobs.list, [failed]);
    answerQuery(api.automations.jobs.get, failed);
    const bringIn = mutationOf(api.library.links.bringIn);
    renderInApp(<JobsView />);
    const row = document.querySelector("[data-job='j3']") as HTMLElement;
    expect(row).toHaveTextContent("YouTube Import");
    fireEvent.click(within(row).getByRole("button", { name: /^YouTube Import job/ }));
    const sheet = await screen.findByRole("dialog", { name: "YouTube Import" });
    expect(within(sheet).getByText(/asks for a sign-in before it shares/)).toBeInTheDocument();
    // The place it names opens right there; no toolkit input is shown.
    expect(within(sheet).getByRole("button", { name: "Site Sign-Ins" })).toBeInTheDocument();
    expect(within(sheet).queryByText("Input")).toBeNull();
    expect(within(sheet).getByRole("link", { name: url })).toHaveAttribute("href", url);
    fireEvent.click(within(sheet).getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(bringIn).toHaveBeenCalledWith({ organizationId: expect.any(String), url }),
    );
  });
});
