import { describe, expect, test } from "vitest";

import { errorMessage, formatBytes, formatDuration } from "./format";

describe("format", () => {
  test("shows the server's own words for a failed call, else the fallback", () => {
    expect(errorMessage({ data: { message: "That name is taken." } }, "Couldn't save.")).toBe(
      "That name is taken.",
    );
    expect(errorMessage(new Error("boom"), "Couldn't save.")).toBe("Couldn't save.");
    expect(errorMessage(null, "Couldn't save.")).toBe("Couldn't save.");
  });

  test("shows file sizes in the largest whole unit", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(3.4 * 1024 * 1024)).toBe("3.4 MB");
    expect(formatBytes(20 * 1024 ** 3)).toBe("20 GB");
  });

  test("shows run times in seconds, then minutes and seconds", () => {
    expect(formatDuration(42_000)).toBe("42s");
    expect(formatDuration(185_000)).toBe("3m 5s");
    expect(formatDuration(-5)).toBe("0s");
  });
});
