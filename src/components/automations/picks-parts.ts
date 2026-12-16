import type { RunDetails } from "./run-steps";

export type RunStep = RunDetails["steps"][number];

export const VIDEO = /\.(mp4|mov|webm|mkv|m4v)(\?|$)/i;

/** "37 s", "1 min 5 s". */
export function length(seconds: number): string {
  const whole = Math.round(seconds);
  return whole < 60 ? `${whole} s` : `${Math.floor(whole / 60)} min ${whole % 60} s`;
}
