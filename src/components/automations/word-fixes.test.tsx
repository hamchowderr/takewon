import { api } from "@convex/_generated/api";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, test, vi } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { type RunDetails, RunSteps } from "./run-steps";
import { clock, type WordFix, WordFixes } from "./word-fixes";

const SONG = "https://files.example/Uploads/I%20Just.mp3";
const words = [
  { text: "Last", start: 27, end: 27.3 },
  { text: "time", start: 27.3, end: 27.5 },
  { text: "I", start: 27.5, end: 27.6 },
  { text: "checked,", start: 27.6, end: 28 },
  { text: "me", start: 29.2, end: 29.4 },
  { text: "and", start: 29.4, end: 29.5 },
  { text: "God", start: 29.5, end: 29.9 },
  { text: "made", start: 29.9, end: 30.2 },
];

/** The word list with its fixes kept, as the run page keeps them. */
function Harness({ onFixes }: { onFixes: (fixes: WordFix[]) => void }) {
  const [fixes, setFixes] = useState<WordFix[]>([]);
  return (
    <WordFixes
      files={[{ url: SONG, words }]}
      fixes={fixes}
      onChange={(next) => {
        setFixes(next);
        onFixes(next);
      }}
    />
  );
}

describe("fixing the words at an approval", () => {
  test("shows each line at the time it was said", () => {
    render(<Harness onFixes={vi.fn()} />);
    expect(screen.getByText("0:27")).toBeInTheDocument();
    // A pause of a second starts a new line.
    expect(screen.getByText("0:29")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fix “made”" })).toBeInTheDocument();
    // The words read with spaces between them, so a line can be found and copied as text.
    expect(screen.getByText("0:27").closest("li")?.textContent).toContain("Last time I checked,");
  });

  test("clicking a word and typing the right one fixes it", () => {
    const onFixes = vi.fn();
    render(<Harness onFixes={onFixes} />);
    fireEvent.click(screen.getByRole("button", { name: "Fix “made”" }));
    const input = screen.getByRole("textbox", { name: "Fix “made”" });
    fireEvent.change(input, { target: { value: "are made in" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onFixes).toHaveBeenLastCalledWith([{ file: 0, word: 7, text: "are made in" }]);
    expect(
      screen.getByRole("button", { name: "“are made in”, fixed from “made”" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/1 word fixed/)).toBeInTheDocument();
  });

  test("typing the word back as it was drops the fix, and Escape changes nothing", () => {
    const onFixes = vi.fn();
    render(<Harness onFixes={onFixes} />);
    fireEvent.click(screen.getByRole("button", { name: "Fix “God”" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "god" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: /fixed from “God”/ }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "God" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(onFixes).toHaveBeenLastCalledWith([]);
    fireEvent.click(screen.getByRole("button", { name: "Fix “I”" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "we" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(onFixes).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "Fix “I”" })).toBeInTheDocument();
  });
});

test("times read as minutes and seconds, with hours when needed", () => {
  expect(clock(27.4)).toBe("0:27");
  expect(clock(3849)).toBe("1:04:09");
});

test("an approval that lets the reviewer fix the words sends the fixes with the approval", () => {
  answerQuery(api.review.reviews.forStep, null);
  const onDecide = vi.fn();
  const waiting = {
    _id: "run_1",
    automationId: "a_1",
    automationName: "Lyric Video With Highlighted Words",
    status: "waiting",
    triggerKind: "upload",
    startedAt: 0,
    retries: 0,
    hasCuts: false,
    trigger: {},
    startedWith: "I Just.mp3",
    retryLimit: 2,
    startedByRun: null,
    startedRuns: [],
    nodes: [{ id: "ok", kind: "approval", input: { fixWords: true }, position: { x: 0, y: 0 } }],
    edges: [],
    steps: [
      {
        _id: "s_ok",
        nodeId: "ok",
        status: "waiting_approval",
        outputs: [],
        startedAt: 0,
        jobs: [],
        retries: 0,
        retryAt: null,
        retryError: null,
        facts: [],
        wordsToFix: [{ url: SONG, words }],
      },
    ],
  } as unknown as RunDetails;
  renderInApp(<RunSteps run={waiting} highlighted={null} busy={false} onDecide={onDecide} />);
  fireEvent.click(screen.getByRole("button", { name: "Fix “made”" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "are made in" } });
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
  fireEvent.click(screen.getByRole("button", { name: "Approve with fixes" }));
  expect(onDecide).toHaveBeenCalledWith("s_ok", true, {
    wordFixes: [{ file: 0, word: 7, text: "are made in" }],
  });
});
