import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { renderInApp } from "@/test/render";

import { passedAlong, type RunDetails, RunSteps } from "./run-steps";

import { CLIP, run, step } from "./run-steps.test-utils";

describe("what passed between steps", () => {
  const START = "https://files.example/uploads/long-interview.mp4?sig=1";
  const withLines = () =>
    run({
      trigger: { file_url: START },
      edges: [
        { id: "e1", source: "if", target: "clips", branch: "yes" },
        { id: "e2", source: "if", target: "caption", branch: "no" },
      ],
    } as Partial<RunDetails>);

  test("each line carries the files that went along it, by the way out of an If", () => {
    const passed = passedAlong(withLines() as Parameters<typeof passedAlong>[0]);
    expect(passed.get("__trigger>if")).toEqual([START]);
    expect(passed.get("if>clips")).toEqual([]);
    expect(passed.get("if>caption")).toEqual([CLIP]);
  });

  test("a line from a step that has not finished carries nothing yet", () => {
    const passed = passedAlong({
      trigger: {},
      nodes: [{ id: "a" }, { id: "b" }],
      edges: [{ source: "a", target: "b" }],
      steps: [{ nodeId: "a", status: "running", outputs: [] }],
    });
    expect(passed.has("a>b")).toBe(false);
    expect(passed.get("__trigger>a")).toEqual([]);
  });

  test("a run started with several files hands every one to its first steps", () => {
    const passed = passedAlong({
      trigger: {
        file_url: "https://f.example/a.mp4",
        files: ["https://f.example/a.mp4", "https://f.example/b.mp4"],
      },
      nodes: [{ id: "a" }],
      edges: [],
      steps: [{ nodeId: "a", status: "running", outputs: [] }],
    });
    expect(passed.get("__trigger>a")).toEqual([
      "https://f.example/a.mp4",
      "https://f.example/b.mp4",
    ]);
  });

  test("each step's row says which files it got", () => {
    renderInApp(<RunSteps run={withLines()} highlighted={null} busy={false} onDecide={vi.fn()} />);
    const ifRow = screen.getByRole("heading", { name: "If" }).closest("li")!;
    expect(ifRow.querySelector("[data-got]")?.textContent).toBe("Got long-interview.mp4");
    const caption = screen.getByRole("heading", { name: "Caption video" }).closest("li")!;
    expect(caption.querySelector("[data-got]")?.textContent).toBe("Got video-caption-29.mp4");
    // A skipped step got nothing, and says nothing about it.
    const clips = screen.getByRole("heading", { name: "Clips for a platform" }).closest("li")!;
    expect(clips.querySelector("[data-got]")).toBeNull();
  });
});

test("an If's own reading of the file is not shown as facts", () => {
  renderInApp(
    <RunSteps
      run={run({
        steps: [
          step({
            nodeId: "if",
            branches: { yes: [], no: [CLIP] },
            facts: [{ label: "Audio codec", value: "aac" }],
          }),
        ],
      })}
      highlighted={null}
      busy={false}
      onDecide={vi.fn()}
    />,
  );
  expect(screen.queryByText("Audio codec")).toBeNull();
});

describe("a step that failed with FFmpeg's whole log", () => {
  const LOG = [
    "Failed to load audio: ffmpeg version 6.1.1 Copyright (c) 2000-2023 the FFmpeg developers",
    "  built with gcc 13",
    "  configuration: --prefix=/usr --enable-gpl --enable-libass",
    "  libavutil      58. 29.100 / 58. 29.100",
    "Input #0, png_pipe, from 'still.png':",
    "  Duration: N/A, bitrate: N/A",
    "  Stream #0:0: Video: png, rgb24, 64x64, 25 fps",
    "Output #0, s16le, to 'pipe:':",
    "[out#0/s16le @ 0x5596e5244280] Output file does not contain any stream",
  ].join("\n");

  function failed(over: Partial<RunDetails["steps"][number]>) {
    renderInApp(
      <RunSteps
        run={run({
          status: "failed",
          steps: [step({ nodeId: "caption", status: "failed", ...over })],
        })}
        highlighted={null}
        busy={false}
        onDecide={vi.fn()}
      />,
    );
    return screen.getByRole("heading", { name: "Caption video" }).closest("li")!;
  }

  test("shows a short plain reason, with the log folded away until asked for", () => {
    const row = failed({ error: LOG });
    expect(row.textContent).toContain(
      "This file is a still image. This step needs a video or audio file.",
    );
    expect(row.textContent).not.toContain("configuration");
    fireEvent.click(within(row).getByRole("button", { name: /Show details/ }));
    expect(row.textContent).toContain("configuration: --prefix=/usr");
    expect(within(row).getByRole("button", { name: /Hide details/ })).toBeTruthy();
  });

  test("the last failed try waiting to go again is shortened the same way", () => {
    const row = failed({ status: "running", retryAt: Date.now() + 60_000, retryError: LOG });
    expect(row.textContent).toContain(
      "The last try failed: This file is a still image. This step needs a video or audio file.",
    );
    expect(row.textContent).not.toContain("libavutil");
  });

  test("a short message has nothing to fold away", () => {
    const row = failed({ error: "Could not download the file." });
    expect(row.textContent).toContain("Could not download the file.");
    expect(within(row).queryByRole("button", { name: /Show details/ })).toBeNull();
  });
});
