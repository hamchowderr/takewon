import { ConvexError } from "convex/values";
import {
  type Edition,
  EDITION_FEATURES,
  EDITION_QUOTAS,
  type Feature,
  FEATURE_LABELS,
  type KeyCheck,
  PUBLIC_KEYS,
  type Quotas,
  UNLIMITED,
  verifyKey,
  verifyRefundList,
} from "@takewon/license";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { BUILD_DATE } from "./buildDate";
import { RELEASE_REFUND_LIST } from "./releaseRefundList";
import { getEdition } from "./edition";
import { TRUSTED_TEST_KEYS } from "./trustedKeys";

/**
 * Which takewon edition this copy runs as, for the paid features (code under `.paid.`
 * files and `paid` folders, licensed by LICENSE_PAID.md).
 *
 * On the hosted edition every feature is on until hosted plans ship. A self-hosted copy
 * runs as what its licence key says, or as the free Community edition without a valid
 * key: one person per team, one team per person, no paid features. The key pasted on the
 * Plan page wins over the Convex setting `TAKEWON_LICENSE_KEY`, as n8n's activated key wins
 * over its setting. The key is checked offline on every call, so a new key works without a restart. A key on the
 * refund list this copy last read (convex/team/refundList.ts) runs as Community.
 */
export type Plan = {
  edition: Edition;
  features: readonly Feature[];
  quotas: Quotas;
  /** The key's holder, when a valid key is in use. */
  holder: { name: string; email: string } | null;
  /** Builds released after this time (Unix seconds) are not covered; null is for good. */
  updatesUntil: number | null;
  /**
   * When this version came out after the key's updates ended: the day they ended (Unix
   * seconds). The key's paid features are then off in this version only.
   */
  updatesEnded: number | null;
  /** The features the key gives that this version may not use, because its updates ended. */
  lockedByUpdates: readonly Feature[];
  /** Why the key in use was refused, when it was. */
  keyProblem: string | null;
  /** Where the key in use came from: pasted in the app, the Convex setting, or none. */
  keySource: KeySource;
};

export type KeySource = "app" | "setting" | null;

/** Whether the paid features are checked on this copy: on every self-hosted copy. */
export function gatesOn(): boolean {
  return getEdition() !== "hosted";
}

const ALL_ON: Plan = {
  edition: "paid",
  features: EDITION_FEATURES.paid,
  quotas: EDITION_QUOTAS.paid,
  holder: null,
  updatesUntil: null,
  updatesEnded: null,
  lockedByUpdates: [],
  keyProblem: null,
  keySource: null,
};

// Ed25519 checks are cheap, but every gated call asks; one key text is checked once.
let checked: { text: string; result: KeyCheck } | null = null;

/** Checks a licence key against this build's public keys. */
export function checkKey(text: string): KeyCheck {
  if (checked?.text !== text) {
    checked = { text, result: verifyKey(text, { ...PUBLIC_KEYS, ...TRUSTED_TEST_KEYS }) };
  }
  return checked.result;
}

/** Why a key on the refund list no longer unlocks anything. */
export const REFUNDED_KEY =
  "This licence key's payment was refunded or disputed, so it no longer unlocks paid features.";

const NONE: ReadonlySet<string> = new Set();

// A refund list is checked once per text, like the key: the one built into this release
// and the newest one kept from the daily check.
const checkedLists = new Map<string, ReadonlySet<string>>();

/** The licence ids on a refund list; none when the list does not check out. */
export function revokedIn(text: string | null | undefined): ReadonlySet<string> {
  if (!text) return NONE;
  let revoked = checkedLists.get(text);
  if (!revoked) {
    const check = verifyRefundList(text, PUBLIC_KEYS);
    revoked = check.ok ? check.revoked : NONE;
    if (checkedLists.size >= 4) checkedLists.clear();
    checkedLists.set(text, revoked);
  }
  return revoked;
}

/** The licence ids on the release's list and on the kept one. */
export function revokedOn(
  kept: string | undefined,
  release = RELEASE_REFUND_LIST,
): ReadonlySet<string> {
  const fromRelease = revokedIn(release);
  const fromKept = revokedIn(kept);
  if (fromRelease.size === 0) return fromKept;
  if (fromKept.size === 0) return fromRelease;
  return new Set([...fromRelease, ...fromKept]);
}

/**
 * The plan a key gives, with the gates on. No key, or a refused one, is Community. A
 * version released after the key's updates ended keeps every bit of data but runs with
 * Community's features and limits, while every version from before then keeps the key's.
 */
export function planFromKey(
  text: string | undefined,
  keySource: KeySource,
  buildDate: number | null = BUILD_DATE,
  revoked: ReadonlySet<string> = NONE,
): Plan {
  const community: Plan = {
    edition: "community",
    features: [],
    quotas: EDITION_QUOTAS.community,
    holder: null,
    updatesUntil: null,
    updatesEnded: null,
    lockedByUpdates: [],
    keyProblem: null,
    keySource: null,
  };
  if (!text) return community;
  const check = checkKey(text);
  if (!check.ok) return { ...community, keyProblem: check.message, keySource };
  const { licence } = check;
  if (revoked.has(licence.lid)) return { ...community, keyProblem: REFUNDED_KEY, keySource };
  const ended =
    licence.updatesUntil !== null && buildDate !== null && buildDate > licence.updatesUntil;
  return {
    edition: licence.edition,
    features: ended ? community.features : licence.features,
    quotas: ended ? community.quotas : { ...EDITION_QUOTAS[licence.edition], ...licence.quotas },
    holder: { name: licence.name, email: licence.email },
    updatesUntil: licence.updatesUntil,
    updatesEnded: ended ? licence.updatesUntil : null,
    lockedByUpdates: ended ? licence.features : [],
    keyProblem: null,
    keySource,
  };
}

/** The key pasted in the app, if there is one. */
export async function storedKey(ctx: QueryCtx | MutationCtx): Promise<Doc<"licenceKey"> | null> {
  return await ctx.db.query("licenceKey").first();
}

/** The plan the key in use gives, whether or not the gates are on. */
export async function keyPlan(ctx: QueryCtx | MutationCtx): Promise<Plan> {
  const stored = await storedKey(ctx);
  const list = await ctx.db.query("licenceRefundList").first();
  const revoked = revokedOn(list?.list);
  if (stored) return planFromKey(stored.key, "app", BUILD_DATE, revoked);
  const setting = process.env.TAKEWON_LICENSE_KEY?.trim();
  return planFromKey(setting || undefined, setting ? "setting" : null, BUILD_DATE, revoked);
}

/** What this copy may use right now. */
export async function planFor(ctx: QueryCtx | MutationCtx): Promise<Plan> {
  return gatesOn() ? await keyPlan(ctx) : ALL_ON;
}

/** Whether this copy may use a feature. */
export async function hasFeature(ctx: QueryCtx | MutationCtx, feature: Feature): Promise<boolean> {
  return (await planFor(ctx)).features.includes(feature);
}

/** Refuses a paid or registered feature the copy's edition does not include. */
export async function requireFeature(ctx: QueryCtx | MutationCtx, feature: Feature): Promise<void> {
  const plan = await planFor(ctx);
  if (plan.features.includes(feature)) return;
  throw new ConvexError({ ...refusal(plan, feature), feature });
}

/** Why a plan leaves a feature out: no key that covers it, or a version too new for the key. */
export function refusal(
  plan: Plan,
  feature: Feature,
): { code: "needs_licence" | "updates_ended"; message: string } {
  if (plan.updatesEnded !== null && plan.lockedByUpdates.includes(feature)) {
    return { code: "updates_ended", message: updatesEnded(feature, plan.updatesEnded) };
  }
  return { code: "needs_licence", message: needsLicence(feature) };
}

/** Better Auth's limit on people in one team: its own default of 100 when there is no limit. */
export function membersPerTeamLimit({ membersPerTeam }: Quotas): number {
  return membersPerTeam === UNLIMITED ? 100 : membersPerTeam;
}

/** Whether one more team is over the limit on teams one person can make. */
export function teamsPerUserReached({ teamsPerUser }: Quotas, teams: number): boolean {
  return teamsPerUser !== UNLIMITED && teams >= teamsPerUser;
}

/** The message for a paid feature the copy's edition does not include. */
export function needsLicence(feature: Feature): string {
  return `${FEATURE_LABELS[feature]} needs a takewon licence key.`;
}

/** The message for a paid feature this version may not use, because the key's updates ended. */
export function updatesEnded(feature: Feature, until: number): string {
  const day = new Date(until * 1000).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  return `${FEATURE_LABELS[feature]} is off in this version of takewon: it came out after your licence key's updates ended on ${day}. Install a version released on or before ${day}, or renew updates.`;
}
