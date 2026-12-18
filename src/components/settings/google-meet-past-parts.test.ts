import { describe, expect, test } from "vitest";
import { byYear, groupTick, type Past, pastSummary } from "./google-meet-past-parts";

const recording = (more: Partial<Past>): Past => ({
  driveFileId: "a",
  topic: "Weekly call",
  startTime: Date.UTC(2026, 5, 1),
  minutes: 30,
  size: 0,
  standing: "new",
  sharedBy: null,
  ...more,
});

describe("past Meet recordings", () => {
  test("a group's box is ticked, empty or part-way", () => {
    expect(groupTick(0, 0)).toBe(false);
    expect(groupTick(0, 3)).toBe(false);
    expect(groupTick(3, 3)).toBe(true);
    expect(groupTick(1, 3)).toBe("indeterminate");
  });

  test("the summary says what was found and what is not in yet", () => {
    expect(pastSummary(null, true)).toMatch(/^Finds every Meet recording/);
    expect(pastSummary([], true)).toBe("No Meet recordings in your Drive.");
    expect(
      pastSummary(
        [
          recording({ driveFileId: "a", sharedBy: "Ana Ruiz" }),
          recording({ driveFileId: "b", standing: "brought" }),
        ],
        false,
      ),
    ).toBe(
      "2 recordings in your Drive, 1 shared with you. 1 not in the Library yet. Showing the newest 2,000.",
    );
    expect(pastSummary([recording({ standing: "duplicate" })], true)).toBe(
      "1 recording in your Drive. All of them are in the Library.",
    );
  });

  test("recordings group by year, newest first as found", () => {
    const years = byYear([
      recording({ driveFileId: "a", startTime: Date.UTC(2026, 3, 1) }),
      recording({ driveFileId: "b", startTime: Date.UTC(2025, 3, 1) }),
    ]).map(([year, list]) => [year, list.length]);
    expect(years).toEqual([
      [2026, 1],
      [2025, 1],
    ]);
  });
});
