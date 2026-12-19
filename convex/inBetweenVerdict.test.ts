import { describe, expect, it } from "vitest";
import { runVerdict } from "./library/inBetweenFiles";

const DAY = 24 * 60 * 60 * 1000;
const now = 100 * DAY;
const run = (status: string, daysAgo: number | null) =>
  ({ status, finishedAt: daysAgo === null ? null : now - daysAgo * DAY }) as Parameters<
    typeof runVerdict
  >[0];

describe("runVerdict", () => {
  it("keeps files with no run for good", () => {
    expect(runVerdict(null, now, 7)).toBe("settle");
  });

  it("clears a finished run's files once they are older than the team keeps them", () => {
    expect(runVerdict(run("done", 8), now, 7)).toBe("clear");
    expect(runVerdict(run("done", 7), now, 7)).toBe("clear");
    expect(runVerdict(run("done", 6), now, 7)).toBe("wait");
  });

  it("waits on a failed or stopped run for a month, then leaves it", () => {
    expect(runVerdict(run("failed", 29), now, 7)).toBe("wait");
    expect(runVerdict(run("failed", 30), now, 7)).toBe("settle");
    expect(runVerdict(run("stopped", 31), now, 7)).toBe("settle");
  });

  it("always waits on a run still going", () => {
    expect(runVerdict(run("running", null), now, 7)).toBe("wait");
    expect(runVerdict(run("waiting", 90), now, 7)).toBe("wait");
  });
});
