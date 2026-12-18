import type { AgentToolAsk } from "@takewon/automation-core";
import { describe, expect, test } from "vitest";
import { askLines, editsFrom, readReply } from "../lib/chatAlerts/toolAnswers";

const ASK: AgentToolAsk = {
  tool: "trim_video",
  title: "Trim Video",
  files: ["interview cut.mp4"],
  settings: [
    {
      name: "start",
      label: "Start",
      value: "00:00:00",
      mayChange: false,
      type: "text",
      choices: [],
    },
    { name: "end", label: "End", value: "00:00:30", mayChange: true, type: "text", choices: [] },
    {
      name: "video_crf",
      label: "Video Crf",
      value: 23,
      mayChange: true,
      type: "number",
      choices: [],
    },
    { name: "fast", label: "Fast", value: false, mayChange: true, type: "yes-no", choices: [] },
    {
      name: "preset",
      label: "Preset",
      value: "medium",
      mayChange: true,
      type: "text",
      choices: ["slow", "medium", "fast"],
    },
  ],
};

describe("what a chat alert says about a tool the agent wants to use", () => {
  test("names the tool, the file and every setting", () => {
    expect(askLines(ASK)).toEqual([
      "The agent wants to use Trim Video on interview cut.mp4.",
      "Start: 00:00:00",
      "End: 00:00:30",
      "Video Crf: 23",
      "Fast: No",
      "Preset: medium",
    ]);
  });
});

describe("settings typed in a chat app's form", () => {
  test("become changes of the right kind, leaving the rest as the agent chose", () => {
    expect(
      editsFrom(ASK, { end: " 00:00:20 ", video_crf: "28", fast: "yes", preset: "SLOW" }),
    ).toEqual({
      ok: true,
      value: { end: "00:00:20", video_crf: 28, fast: true, preset: "slow" },
    });
    // Unchanged or empty values are not changes; a fixed setting can't change.
    expect(editsFrom(ASK, { end: "00:00:30", video_crf: "", start: "00:01:00" })).toEqual({
      ok: true,
      value: {},
    });
  });

  test("a value of the wrong kind is refused, naming what fits", () => {
    expect(editsFrom(ASK, { video_crf: "high" })).toEqual({
      ok: false,
      problem: "Video Crf must be a number.",
    });
    expect(editsFrom(ASK, { preset: "quick" })).toEqual({
      ok: false,
      problem: "Preset must be slow, medium or fast.",
    });
    expect(editsFrom(ASK, { fast: "maybe" })).toEqual({
      ok: false,
      problem: "Fast must be Yes or No.",
    });
  });
});

describe("a written reply to the alert", () => {
  test('"No" and why says no with that reason', () => {
    expect(readReply(ASK, "No, keep the whole answer.")).toEqual({
      ok: true,
      value: { approved: false, reason: "keep the whole answer." },
    });
    expect(readReply(ASK, "no")).toEqual({ ok: true, value: { approved: false } });
  });

  test('"Yes" approves as the agent chose', () => {
    expect(readReply(ASK, "Yes")).toEqual({ ok: true, value: { approved: true, edits: {} } });
  });

  test("settings by name change them and approve", () => {
    expect(readReply(ASK, "End: 00:00:20\nvideo crf: 30")).toEqual({
      ok: true,
      value: { approved: true, edits: { end: "00:00:20", video_crf: 30 } },
    });
  });

  test("a fixed setting, an unknown one or a bad value is explained", () => {
    expect(readReply(ASK, "Start: 00:00:05")).toEqual({
      ok: false,
      problem: "Start is set on the step and can't be changed.",
    });
    expect(readReply(ASK, "make it shorter")).toEqual({
      ok: false,
      problem:
        'I couldn\'t read that. Reply "No" and why, or a setting and its new value, like "End: …". You can change End, Video Crf, Fast or Preset.',
    });
    expect(readReply(ASK, "Video crf: lots")).toEqual({
      ok: false,
      problem: "Video Crf must be a number.",
    });
  });
});
