import { getStep } from "@takewon/step-catalog";
import { describe, expect, test } from "vitest";

import { stepSummary } from "./step-summary";

const summary = (id: string, input: Record<string, unknown> = {}) =>
  stepSummary(getStep(id)!, input);

describe("a step in plain words", () => {
  test("says what goes in and what comes out", () => {
    expect(summary("video-caption")).toMatchObject({
      takes: "a video",
      gives: "one file, captioned",
    });
    expect(summary("video-split").gives).toMatch(/^several files/);
    expect(summary("media-metadata").gives).toBe("details the next steps can use");
    // A recipe makes one file, unless it makes one for each of several outputs.
    expect(summary("recipe-crop-vertical", { shape: "1:1" }).gives).toBe("one file, 1:1");
    expect(summary("recipe-length-cuts").gives).toMatch(/^several files/);
  });

  test("says what Trim keeps, also with nothing set", () => {
    expect(summary("video-trim").edit).toBe(
      "Keeps the whole video until a start or an end is set.",
    );
    expect(summary("video-trim", { start: "00:00:05", end: "00:01:30" }).edit).toBe(
      "Keeps 00:00:05 to 00:01:30.",
    );
    expect(summary("video-trim", { start: "00:00:05" }).edit).toBe("Keeps 00:00:05 to the end.");
  });

  test("says the crop by shape, at its defaults or as set", () => {
    expect(summary("recipe-crop-vertical").edit).toBe(
      "Cuts a 9:16 slice from the middle, as tall as the video, and makes it 1080 by 1920.",
    );
    expect(summary("recipe-crop-vertical", { shape: "1:1", across: 0 }).edit).toBe(
      "Cuts a 1:1 slice from the left edge, as tall as the video, and makes it 1080 by 1080.",
    );
  });

  test("says the caption style when one is picked", () => {
    expect(summary("video-caption", { settings: { style: "word_by_word" } }).edit).toBe(
      "Writes what is said on the video, word by word style.",
    );
  });
});
