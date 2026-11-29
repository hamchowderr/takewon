import { myTimeZone } from "./time-zone";

const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" });
const dayMonthYear = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** "6 November", with the year only when it is not this year. */
export function dayOf(at: number, now = Date.now()): string {
  return new Date(at).getFullYear() === new Date(now).getFullYear()
    ? dayMonth.format(at)
    : dayMonthYear.format(at);
}

/** The exact moment, for a hover title. */
export function exactly(at: number): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: myTimeZone(),
  }).format(at);
}

/** The calendar day of a moment in a time zone, as "2026-11-20", to tell days apart. */
function dayKey(at: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/**
 * The day and time something happened, in the person's time zone: "Today at 3:04 PM",
 * "Yesterday at 9:15 AM", "Fri, Nov 20 at 3:04 AM", with the year when it is not this
 * year. For logs such as runs, where "last week" does not say which run is which.
 */
export function dayAndTime(at: number, now = Date.now(), timeZone = myTimeZone()): string {
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(at);
  const day = dayKey(at, timeZone);
  if (day === dayKey(now, timeZone)) return `Today at ${time}`;
  if (day === dayKey(now - 86_400_000, timeZone)) return `Yesterday at ${time}`;
  const sameYear = day.slice(0, 4) === dayKey(now, timeZone).slice(0, 4);
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(at);
  return `${date} at ${time}`;
}
