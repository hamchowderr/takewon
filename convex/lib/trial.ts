import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getEdition } from "./edition";

/**
 * The trial length to set once trials come back (TRIAL_DAYS=3). Trials are off unless
 * TRIAL_DAYS is set: Takewon is a closed beta, and nobody in it is on a trial
 * (Chowderr, 2026-11-30).
 */
export const DEFAULT_TRIAL_DAYS = 3;
const DAY = 24 * 60 * 60 * 1000;

/**
 * The length of a new team's free trial in days, or null when trials are off: always null
 * on a self-hosted copy (the owner bought it), and on the hosted edition unless TRIAL_DAYS
 * is a number above 0. No card is asked for at any point.
 */
export function trialDays(env: Record<string, string | undefined> = process.env): number | null {
  if (getEdition() !== "hosted") return null;
  const raw = env.TRIAL_DAYS?.trim();
  if (!raw) return null;
  const days = Number(raw);
  return Number.isFinite(days) && days > 0 ? days : null;
}

export type TrialState =
  | { kind: "none" }
  | { kind: "paid" }
  | { kind: "trial"; endsAt: number; repeat: boolean }
  | { kind: "ended"; endsAt: number; repeat: boolean };

/** Where a team whose trial is ending goes to buy, from BUY_URL. Null when it is not set. */
export function buyUrl(env: Record<string, string | undefined> = process.env): string | null {
  const url = env.BUY_URL?.trim();
  return url && /^https?:\/\//.test(url) ? url : null;
}

/** Whether free trials are on at all. While they are off, no trial limits anyone. */
export function trialsOn(env: Record<string, string | undefined> = process.env): boolean {
  return trialDays(env) !== null;
}

/**
 * A team's trial. `none` while trials are off, even for a team that has a trial from
 * before: its row is kept, so a trial can mean something again once they are back on.
 */
export async function trialOf(
  ctx: QueryCtx | MutationCtx,
  organizationId: string,
  now = Date.now(),
): Promise<TrialState> {
  if (!trialsOn()) return { kind: "none" };
  const trial = await ctx.db
    .query("teamTrials")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .unique();
  if (!trial) return { kind: "none" };
  if (trial.paidAt !== undefined) return { kind: "paid" };
  const repeat = trial.repeatOf !== undefined;
  return trial.endsAt > now
    ? { kind: "trial", endsAt: trial.endsAt, repeat }
    : { kind: "ended", endsAt: trial.endsAt, repeat };
}

/** Said wherever something would have started for a team whose trial is over. */
export const TRIAL_ENDED_MESSAGE =
  "Your free trial has ended, so nothing new starts. Everything you made is kept and starts again once you have takewon.";

/** The end of a trial that starts at `startedAt` and lasts `days` days. */
export function trialEnd(startedAt: number, days: number): number {
  return startedAt + days * DAY;
}

/** Whole days left, rounded up, so the last few hours still read as "1 day left". */
export function daysLeft(endsAt: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((endsAt - now) / DAY));
}

/** How many teams made from one network in 30 days get fresh trial days (TRIALS_PER_NETWORK, 2). */
export function trialsPerNetwork(env: Record<string, string | undefined> = process.env): number {
  const raw = Number(env.TRIALS_PER_NETWORK?.trim() || "");
  return Number.isInteger(raw) && raw > 0 ? raw : 2;
}
