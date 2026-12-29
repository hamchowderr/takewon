import { api } from "@convex/_generated/api";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { aiLine, type RunDetails, RunSteps } from "./run-steps";

import { CLIP, rows, run, step } from "./run-steps.test-utils";

describe("what a run spent on AI", () => {
  test("shows beside the tally, with the team's limit when it has one", () => {
    const spent = run({
      aiSpent: 120_000,
      aiLimit: 1_000_000,
      nodes: [{ id: "chapters", kind: "chapters", input: {}, position: { x: 0, y: 0 } }],
      steps: [step({ nodeId: "chapters", aiSpent: 120_000 })],
    } as Partial<RunDetails>);
    renderInApp(<RunSteps run={spent} highlighted={null} busy={false} onDecide={vi.fn()} />);
    expect(screen.getByText("AI $0.12 of $1.00")).toHaveAttribute("data-ai-spent", "run");
    const row = screen.getByRole("heading", { name: "Chapters and show notes" }).closest("li")!;
    expect(within(row).getByText("AI $0.12")).toHaveAttribute("data-ai-spent", "step");
  });

  test("says nothing for a run that asked nothing and has no limit", () => {
    renderInApp(<RunSteps run={run()} highlighted={null} busy={false} onDecide={vi.fn()} />);
    expect(document.querySelector("[data-ai-spent]")).toBeNull();
    expect(aiLine({ aiSpent: 0, aiLimit: null })).toBeNull();
    expect(aiLine({ aiSpent: 0, aiLimit: 500_000 })).toBe("AI $0.00 of $0.50");
    expect(aiLine({ aiSpent: 3_000, aiLimit: null })).toBe("AI under $0.01");
  });
});

describe("what happened in a run", () => {
  test("lists the start and then each step in the canvas's order, with a tally", () => {
    renderInApp(<RunSteps run={run()} highlighted={null} busy={false} onDecide={vi.fn()} />);
    expect(screen.getByText("2 done, 1 skipped")).toBeTruthy();
    const headings = within(screen.getByRole("region", { name: "What happened" }))
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual(["New upload", "If", "Clips for a platform", "Caption video"]);
    expect(rows()[0].textContent).toContain("Started with long-interview.mp4");
  });

  test("says in words what each step did, and how long it took", () => {
    renderInApp(<RunSteps run={run()} highlighted={null} busy={false} onDecide={vi.fn()} />);
    const ifRow = screen.getByRole("heading", { name: "If" }).closest("li")!;
    expect(ifRow.textContent).toContain("The file went out by No.");
    expect(ifRow.textContent).toContain("1m 3s");
    const skipped = screen.getByRole("heading", { name: "Clips for a platform" }).closest("li")!;
    expect(skipped.textContent).toContain("No files came this way.");
    expect(skipped.textContent).not.toContain("1m 3s");
  });

  test("Add Motion Graphics with nothing to draw says the video went on unchanged", () => {
    const note = "Nothing to draw on the video, so it went on unchanged.";
    renderInApp(
      <RunSteps
        run={run({
          nodes: [{ id: "motion", kind: "motion", input: {}, position: { x: 0, y: 0 } }],
          steps: [step({ nodeId: "motion", outputs: [CLIP], pickNote: note })],
        } as never)}
        highlighted={null}
        busy={false}
        onDecide={vi.fn()}
      />,
    );
    const row = screen.getByRole("heading", { name: "Add Motion Graphics" }).closest("li")!;
    expect(row.textContent).toContain(note);
    expect(row.textContent).not.toContain("Nothing to add");
  });

  test("shows what a step found out as labelled facts, never raw data", () => {
    renderInApp(<RunSteps run={run()} highlighted={null} busy={false} onDecide={vi.fn()} />);
    const caption = screen.getByRole("heading", { name: "Caption video" }).closest("li")!;
    expect(within(caption).getByText("Duration").tagName).toBe("DT");
    expect(within(caption).getByText("8").tagName).toBe("DD");
    expect(caption.textContent).toContain("Made 1 file.");
    expect(document.body.textContent).not.toContain("{");
  });

  test("files show as small tiles, and choosing one plays it larger", () => {
    renderInApp(<RunSteps run={run()} highlighted={null} busy={false} onDecide={vi.fn()} />);
    const files = screen.getByRole("list", { name: "Files from Caption video" });
    fireEvent.click(within(files).getByRole("button", { name: /video-caption-29\.mp4/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "video-caption-29.mp4" })).toBeTruthy();
    expect(dialog.querySelector("video[controls]")?.getAttribute("src")).toBe(CLIP);
  });

  test("files the toolkit named after a job id show by readable names", () => {
    renderInApp(
      <RunSteps
        run={run({ outputNames: { [CLIP]: "Long interview clip 1" } })}
        highlighted={null}
        busy={false}
        onDecide={vi.fn()}
      />,
    );
    const files = screen.getByRole("list", { name: "Files from Caption video" });
    fireEvent.click(within(files).getByRole("button", { name: /Long interview clip 1/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Long interview clip 1" })).toBeTruthy();
    expect(document.body.textContent).not.toContain("video-caption-29.mp4");
  });

  test("the clips a Clips for a platform step cut show as tiles tagged with the platform", () => {
    const cut = "https://files.example/out/ca4934e3_output_0.mp4";
    renderInApp(
      <RunSteps
        run={run({
          steps: [step({ nodeId: "clips", outputs: [cut] })],
          outputNames: { [cut]: "Long interview Instagram Reels clip 1" },
          outputPlatforms: { [cut]: "Instagram Reels" },
        })}
        highlighted={null}
        busy={false}
        onDecide={vi.fn()}
      />,
    );
    expect(screen.getByText("Made 1 file.")).toBeTruthy();
    const files = screen.getByRole("list", { name: "Files from Clips for a platform" });
    const tile = within(files).getByRole("button", {
      name: /Long interview Instagram Reels clip 1/,
    });
    expect(within(tile).getByTitle("Made for Instagram Reels")).toBeTruthy();
    fireEvent.click(tile);
    expect(within(screen.getByRole("dialog")).getByTitle("Made for Instagram Reels")).toBeTruthy();
  });

  test("past eight files, the rest are in Library", () => {
    const many = Array.from({ length: 11 }, (_, i) => `https://files.example/out/clip-${i}.mp4`);
    renderInApp(
      <RunSteps
        run={run({ steps: [step({ nodeId: "caption", outputs: many })] })}
        highlighted={null}
        busy={false}
        onDecide={vi.fn()}
      />,
    );
    const files = screen.getByRole("list", { name: "Files from Caption video" });
    expect(within(files).getAllByRole("listitem")).toHaveLength(8);
    expect(screen.getByRole("link", { name: "Library" }).getAttribute("href")).toBe(
      "/library?tab=made",
    );
  });

  test("an approval waiting on someone can be decided from its row", () => {
    answerQuery(api.review.reviews.forStep, "review_1");
    const onDecide = vi.fn();
    renderInApp(
      <RunSteps
        run={run({
          status: "waiting",
          nodes: [{ id: "ok", kind: "approval", input: {}, position: { x: 0, y: 0 } }],
          steps: [step({ nodeId: "ok", status: "waiting_approval", finishedAt: undefined })],
        } as Partial<RunDetails>)}
        highlighted={null}
        busy={false}
        onDecide={onDecide}
      />,
    );
    expect(screen.getByText("Waiting for someone to check the files.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onDecide).toHaveBeenCalledWith("s_ok", false);
    expect(screen.getByRole("link", { name: "Open the review room" }).getAttribute("href")).toBe(
      "/review/review_1",
    );
  });

  test("a failed step shows why, and a step chosen on the canvas is marked", () => {
    renderInApp(
      <RunSteps
        run={run({
          status: "failed",
          steps: [
            step({ nodeId: "caption", status: "failed", error: "The toolkit could not read it." }),
          ],
        })}
        highlighted="caption"
        busy={false}
        onDecide={vi.fn()}
      />,
    );
    const row = screen.getByRole("heading", { name: "Caption video" }).closest("li")!;
    expect(row.textContent).toContain("Stopped here.");
    expect(within(row).getByText("The toolkit could not read it.")).toBeTruthy();
    expect(row.getAttribute("data-marked")).toBe("true");
  });

  test("a run with no starting file just says it started", () => {
    renderInApp(
      <RunSteps
        run={run({ startedWith: null, triggerKind: "manual" })}
        highlighted={null}
        busy={false}
        onDecide={vi.fn()}
      />,
    );
    expect(rows()[0].textContent).toContain("Run by hand");
    expect(rows()[0].textContent).toContain("Started this run.");
  });
});

describe("files on their way to the finished ones", () => {
  test("are folded away under the step that handed them on, the finished ones shown", () => {
    const RAW = "https://files.example/out/clip-raw.mp4";
    renderInApp(
      <RunSteps
        run={run({
          edges: [{ id: "clips>caption", source: "clips", target: "caption" }],
          steps: [
            step({ nodeId: "if", branches: { yes: [], no: [] } }),
            step({ nodeId: "clips", outputs: [RAW] }),
            step({ nodeId: "caption", outputs: [CLIP] }),
          ],
        })}
        highlighted={null}
        busy={false}
        onDecide={vi.fn()}
      />,
    );
    expect(screen.getByRole("list", { name: "Files from Caption video" })).toBeVisible();
    expect(screen.queryByRole("list", { name: /Files from Clips/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the file it handed on" }));
    expect(screen.getByRole("list", { name: /Files from Clips/ })).toBeVisible();
  });
});
