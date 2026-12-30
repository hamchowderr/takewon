import { api } from "@convex/_generated/api";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { HomeView } from "./home-view";

const NOW = Date.now();
const SETUP_DONE = {
  toolkit: true,
  bucket: true,
  brand: true,
  automationOn: true,
  firstRun: true,
  goals: true,
  recordings: true,
};
const run = (n: number, status: string, extra: Record<string, unknown> = {}) => ({
  runId: `run${n}`,
  automationId: "auto1",
  automationName: "Weekly clips",
  status,
  startedAt: NOW - n * 60_000,
  finishedAt: null,
  startedWith: `episode ${n}.mp4`,
  error: null,
  ...extra,
});

function summary(overrides: Record<string, unknown> = {}) {
  return {
    week: { runs: 12, done: 10, failed: 1, going: 1 },
    recentRuns: [run(1, "done"), run(2, "failed", { error: "The toolkit did not answer." })],
    failures: [run(2, "failed", { error: "The toolkit did not answer." })],
    automations: { total: 4, on: 3, offered: 0 },
    setup: SETUP_DONE,
    ...overrides,
  };
}

const CONNECTION = {
  _id: "c1",
  ours: false,
  baseUrl: "https://toolkit.example",
  apiKeyHint: "1234",
  status: "ok",
  buildNumber: "210",
  bucket: "media",
  lastCheckedAt: NOW,
  lastError: null,
};

beforeEach(() => {
  answerQuery(api.integrations.toolkitConnections.list, [CONNECTION]);
  answerQuery(api.automations.runs.waitingApprovals, []);
});

describe("the home page", () => {
  test("says how the week went in one sentence", () => {
    answerQuery(api.team.home.summary, summary());
    renderInApp(<HomeView />);
    expect(screen.getByRole("heading", { level: 1, name: TEAM.name })).toBeTruthy();
    expect(screen.getByTestId("home-week").textContent).toBe(
      "3 automations on. 12 runs this week, 1 failed.",
    );
    // The week's figures in one strip of cards, like a dashboard.
    const week = screen.getByRole("region", { name: "This week" });
    const figure = (label: string) =>
      within(week).getByText(label).closest("div")!.parentElement!.querySelector("dd")!.textContent;
    expect(figure("Runs")).toBe("12");
    expect(figure("Finished")).toBe("10");
    expect(figure("Failed")).toBe("1");
    expect(figure("Waiting for you")).toBe("0");
  });

  test("puts what needs you first: approvals and this week's failures", () => {
    answerQuery(api.team.home.summary, summary());
    answerQuery(api.automations.runs.waitingApprovals, [
      {
        runStepId: "s1",
        runId: "run9",
        automationId: "auto2",
        automationName: "Podcast master",
        waitingSince: NOW - 3_600_000,
        forYou: true,
        asked: ["Olu"],
      },
      {
        runStepId: "s2",
        runId: "run10",
        automationId: "auto3",
        automationName: "Trim long answers",
        waitingSince: NOW - 600_000,
        forYou: false,
        asked: [],
        toolAsk: { tool: "trim_video", title: "Trim Video", files: [], settings: [] },
      },
    ]);
    renderInApp(<HomeView />);
    const needs = screen.getByRole("region", { name: "Needs you" });
    expect(within(needs).getAllByRole("link", { name: "Review" })[0].getAttribute("href")).toBe(
      "/automations/auto2/runs/run9",
    );
    expect(within(needs).getByText("Asks you")).toBeTruthy();
    // An Agent step's tool that asks first says which tool.
    expect(needs).toHaveTextContent("Trim long answers wants to use Trim Video");
    expect(needs).toHaveTextContent("Podcast master is waiting for approval");
    // How long it has waited is the day and time it started waiting, never "1 hour ago".
    expect(needs).toHaveTextContent(/Since .+ at \d{1,2}:\d{2} [AP]M/);
    expect(needs).not.toHaveTextContent(/ ago/);
    expect(within(needs).getByText(/failed on/).textContent).toContain("on episode 2.mp4");
    expect(
      within(needs).getByRole("link", { name: "Pick up failed runs" }).getAttribute("href"),
    ).toBe("/runs?show=failed");
    expect(within(needs).getByText("The toolkit did not answer.")).toBeTruthy();
    expect(
      within(needs).getByRole("link", { name: "See what happened" }).getAttribute("href"),
    ).toBe("/automations/auto1/runs/run2");
  });

  test("a toolkit that lacks the step says to update it, never its HTML page", () => {
    const html =
      'The toolkit refused the job (HTTP 404). <!doctype html>\n<html lang="en">\n<title>404 Not Found</title>\n<h1>Not Found</h1>';
    answerQuery(
      api.team.home.summary,
      summary({ failures: [run(2, "failed", { error: html })], recentRuns: [run(1, "done")] }),
    );
    renderInApp(<HomeView />);
    const needs = screen.getByRole("region", { name: "Needs you" });
    expect(
      within(needs).getByText(
        "Your toolkit does not have this step yet. Update it to the latest version.",
      ),
    ).toBeTruthy();
    expect(needs.textContent).not.toMatch(/<!doctype|<html|HTTP 404/i);
  });

  test("leaves out Needs you when nothing does", () => {
    answerQuery(api.team.home.summary, summary({ failures: [] }));
    renderInApp(<HomeView />);
    expect(screen.queryByRole("region", { name: "Needs you" })).toBeNull();
  });

  test("lists the latest runs with the file each one worked on", () => {
    answerQuery(api.team.home.summary, summary());
    renderInApp(<HomeView />);
    const latest = screen.getByRole("region", { name: "Latest runs" });
    const links = within(latest).getAllByRole("link", { name: /Weekly clips/ });
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute("href")).toBe("/automations/auto1/runs/run1");
    expect(links[0].closest("li")?.textContent).toContain("episode 1.mp4");
  });

  test("shows each latest run as its own row with what it worked on, when and how long", () => {
    answerQuery(
      api.team.home.summary,
      summary({ recentRuns: [run(1, "done", { finishedAt: NOW - 60_000 + 95_000 })] }),
    );
    renderInApp(<HomeView />);
    const list = screen.getByRole("list", { name: "Latest runs" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("episode 1.mp4");
    expect(rows[0].textContent).toMatch(/Started (Today|Yesterday)/);
    expect(rows[0].textContent).toContain("Took 1m 35s");
    expect(within(rows[0]).getByText("Done")).toBeTruthy();
    expect(list.closest(".bg-surface")).toBeNull();
  });

  test("says ones setting up added are offered on uploads, as setting up said", () => {
    answerQuery(
      api.team.home.summary,
      summary({
        week: { runs: 0, done: 0, failed: 0, going: 0 },
        automations: { total: 1, on: 0, offered: 1 },
      }),
    );
    renderInApp(<HomeView />);
    expect(screen.getByTestId("home-week").textContent).toBe(
      "1 automation offered on uploads. Nothing has run this week.",
    );
    expect(screen.getByTestId("home-week").textContent).not.toMatch(/automation on/);
  });

  test("shows no templates: those live on the Automations page", () => {
    answerQuery(
      api.team.home.summary,
      summary({
        recentRuns: [],
        failures: [],
        week: { runs: 0, done: 0, failed: 0, going: 0 },
        automations: { total: 0, on: 0, offered: 0 },
        setup: { ...SETUP_DONE, automationOn: false, firstRun: false },
      }),
    );
    renderInApp(<HomeView />);
    expect(screen.getByTestId("home-week").textContent).toBe(
      "No automations yet. Start from a template on the Automations page.",
    );
    expect(screen.queryByRole("region", { name: /Ready-made/ })).toBeNull();
    expect(screen.queryByRole("region", { name: /Goes well/ })).toBeNull();
    expect(screen.queryByText("Podcast Master And Transcript")).toBeNull();
    // Getting started still says where to find one.
    const setup = screen.getByRole("region", { name: /Getting started/ });
    expect(
      within(setup)
        .getByRole("link", { name: /Switch on an automation/ })
        .getAttribute("href"),
    ).toBe("/automations/new");
  });

  test("shows getting started only while something is left, as a banner above the figures", () => {
    answerQuery(
      api.team.home.summary,
      summary({ setup: { ...SETUP_DONE, brand: false, firstRun: false } }),
    );
    const { unmount } = renderInApp(<HomeView />);
    const setup = screen.getByRole("region", { name: "Getting started, 3 of 5 done" });
    expect(within(setup).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("3");
    expect(
      within(setup)
        .getByRole("link", { name: /Add your logo/ })
        .getAttribute("href"),
    ).toBe("/brand");
    expect(within(setup).getAllByRole("link")).toHaveLength(2);
    unmount();
    answerQuery(api.team.home.summary, summary());
    renderInApp(<HomeView />);
    expect(screen.queryByRole("region", { name: /Getting started/ })).toBeNull();
  });

  test("getting started can be closed, and stays closed for this team", async () => {
    window.localStorage.clear();
    const user = userEvent.setup();
    answerQuery(api.team.home.summary, summary({ setup: { ...SETUP_DONE, brand: false } }));
    const { unmount } = renderInApp(<HomeView />);
    await user.click(screen.getByRole("button", { name: "Hide getting started" }));
    expect(screen.queryByRole("region", { name: /Getting started/ })).toBeNull();
    unmount();
    renderInApp(<HomeView />);
    expect(screen.queryByRole("region", { name: /Getting started/ })).toBeNull();
    window.localStorage.clear();
  });

  test("asks what the team makes until it is answered", () => {
    answerQuery(api.team.home.summary, summary({ setup: { ...SETUP_DONE, goals: false } }));
    renderInApp(<HomeView />);
    const setup = screen.getByRole("region", { name: "Getting started, 4 of 5 done" });
    expect(
      within(setup)
        .getByRole("link", { name: /Tell us what you make/ })
        .getAttribute("href"),
    ).toBe("/get-started");
  });

  test("keeps Connect your recordings until a recording app is connected", () => {
    answerQuery(api.team.home.summary, summary({ setup: { ...SETUP_DONE, recordings: false } }));
    renderInApp(<HomeView />);
    const setup = screen.getByRole("region", { name: "Getting started, 4 of 5 done" });
    expect(
      within(setup)
        .getByRole("link", { name: /Connect your recordings/ })
        .getAttribute("href"),
    ).toBe("/settings/integrations?tab=meetings");
  });

  test("never mentions the toolkit: no button, no setup steps, nothing while it works", () => {
    answerQuery(
      api.team.home.summary,
      summary({
        failures: [],
        recentRuns: [run(1, "done")],
        setup: { ...SETUP_DONE, toolkit: false, bucket: false, brand: false },
      }),
    );
    const { container } = renderInApp(<HomeView />);
    expect(container.textContent).not.toMatch(/toolkit/i);
    expect(screen.queryByRole("link", { name: /Connect/ })).toBeNull();
    expect(screen.queryByTestId("processing-status")).toBeNull();
  });

  test("with nothing set up to process videos, Needs you points to Settings", () => {
    answerQuery(api.team.home.summary, summary({ failures: [] }));
    answerQuery(api.integrations.toolkitConnections.list, []);
    const { container } = renderInApp(<HomeView />);
    const needs = screen.getByRole("region", { name: "Needs you" });
    expect(within(needs).getByTestId("processing-status").textContent).toBe(
      "Video processing is not set up yet.",
    );
    expect(within(needs).getByRole("link", { name: "Open settings" }).getAttribute("href")).toBe(
      "/settings/toolkit",
    );
    expect(container.textContent).not.toMatch(/toolkit/i);
  });

  test("when processing stops answering, Needs you says so and points to Settings", () => {
    answerQuery(api.team.home.summary, summary({ failures: [] }));
    answerQuery(api.integrations.toolkitConnections.list, [
      { ...CONNECTION, status: "failing", lastError: "Connection refused." },
    ]);
    renderInApp(<HomeView />);
    const needs = screen.getByRole("region", { name: "Needs you" });
    expect(within(needs).getByTestId("processing-status").textContent).toBe(
      "Video processing is not answering.",
    );
    expect(within(needs).getByRole("link", { name: "Open settings" }).getAttribute("href")).toBe(
      "/settings/toolkit",
    );
    expect(screen.queryByText("https://toolkit.example")).toBeNull();
    expect(screen.queryByText("Connection refused.")).toBeNull();
  });

  test("when ours stops answering, it says we're on it, with nothing to do", () => {
    answerQuery(api.team.home.summary, summary({ failures: [] }));
    answerQuery(api.integrations.toolkitConnections.list, [
      { ...CONNECTION, ours: true, apiKeyHint: "", status: "failing", lastError: "Refused." },
    ]);
    renderInApp(<HomeView />);
    expect(screen.getByTestId("processing-status").textContent).toMatch(/We're on it/);
    expect(screen.queryByRole("link", { name: "Open settings" })).toBeNull();
  });
});
