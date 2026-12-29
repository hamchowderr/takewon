import { describe, expect, test } from "vitest";

import { formatDuration, stepHref, stepIdOfPage } from "./catalog";

describe("step page addresses", () => {
  test("Custom edit has a plain address, never one named after the tool underneath", () => {
    expect(stepHref("ffmpeg-compose")).toBe("/steps/custom-edit");
    expect(stepIdOfPage("custom-edit")).toBe("ffmpeg-compose");
  });

  test("other steps keep their own id as the address", () => {
    expect(stepHref("video-trim")).toBe("/steps/video-trim");
    expect(stepIdOfPage("video-trim")).toBeUndefined();
  });
});

describe("formatDuration", () => {
  test("says long runs in hours and days, never thousands of minutes", () => {
    expect(formatDuration(45_000)).toBe("45s");
    expect(formatDuration(200_000)).toBe("3m 20s");
    expect(formatDuration(1710 * 60_000)).toBe("28h 30m");
    expect(formatDuration(60 * 60_000)).toBe("1h 0m");
    expect(formatDuration(52 * 3_600_000)).toBe("2d 4h");
  });
});
