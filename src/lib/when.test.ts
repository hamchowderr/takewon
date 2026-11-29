import { describe, expect, test } from "vitest";

import { dayAndTime, dayOf } from "./when";

const NOW = new Date("2026-11-22T12:00:00Z").getTime();
const MINUTE = 60_000;

describe("a day", () => {
  test("a day leaves out the year when it is this year", () => {
    expect(dayOf(new Date("2026-11-06T12:00:00Z").getTime(), NOW)).toBe("6 November");
    expect(dayOf(new Date("2025-03-02T12:00:00Z").getTime(), NOW)).toBe("2 March 2025");
  });
});

describe("the day and time a run started", () => {
  const LA = "America/Los_Angeles";
  // 2026-11-22T12:00Z is 4:00 AM on 22 November in Los Angeles.
  test("today and yesterday by name, with the time", () => {
    expect(dayAndTime(new Date("2026-11-22T11:04:00Z").getTime(), NOW, LA)).toBe(
      "Today at 3:04 AM",
    );
    expect(dayAndTime(new Date("2026-11-21T23:30:00Z").getTime(), NOW, LA)).toBe(
      "Yesterday at 3:30 PM",
    );
  });

  test("older days by date, never 'last week'", () => {
    expect(dayAndTime(new Date("2026-11-20T11:04:00Z").getTime(), NOW, LA)).toBe(
      "Fri, Nov 20 at 3:04 AM",
    );
    expect(dayAndTime(new Date("2025-03-02T20:00:00Z").getTime(), NOW, LA)).toBe(
      "Sun, Mar 2, 2025 at 12:00 PM",
    );
  });

  test("goes by the time zone it is given", () => {
    expect(dayAndTime(new Date("2026-11-22T11:04:00Z").getTime(), NOW, "Europe/London")).toBe(
      "Today at 11:04 AM",
    );
  });
});
