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
} from "@takewon/license";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getEdition } from "./edition";

/**
 * Which takewon edition this copy runs as, for the paid features (code under `.paid.`
 * files and `paid` folders, licensed by LICENSE_PAID.md).
 *
 * While `LICENSE_GATES` is unset every feature is on, as it is for everyone in the beta,
 * and on the hosted edition every feature is on until hosted plans ship. With
 * `LICENSE_GATES=on` a self-hosted copy runs as what its licence key says, or as the free
 * Community edition without a valid key. The key pasted on the Plan page wins over the
 * Convex setting `TAKEWON_LICENSE_KEY`, as n8n's activated key wins over its setting. The
 * key is checked offline on every call, so a new key works without a restart.
 */
export type Plan = {
  edition: Edition;
  features: readonly Feature[];
  quotas: Quotas;
  /** The key's holder, when a valid key is in use. */
  holder: { name: string; email: string } | null;
  /** Builds released after this time (Unix seconds) are not covered; null is for good. */
  updatesUntil: number | null;
  /** Why the key in use was refused, when it was. */
  keyProblem: string | null;
  /** Where the key in use came from: pasted in the app, the Convex setting, or none. */
  keySource: KeySource;
};

export type KeySource = "app" | "setting" | null;

/** Whether the paid features are checked at all on this copy. */
export function gatesOn(): boolean {
  return process.env.LICENSE_GATES === "on" && getEdition() !== "hosted";
}

const ALL_ON: Plan = {
  edition: "paid",
  features: EDITION_FEATURES.paid,
  quotas: EDITION_QUOTAS.paid,
  holder: null,
  updatesUntil: null,
  keyProblem: null,
  keySource: null,
};

// Ed25519 checks are cheap, but every gated call asks; one key text is checked once.
let checked: { text: string; result: KeyCheck } | null = null;

/** Checks a licence key against this build's public keys. */
export function checkKey(text: string): KeyCheck {
  if (checked?.text !== text) checked = { text, result: verifyKey(text, PUBLIC_KEYS) };
  return checked.result;
}

/** The plan a key gives, with the gates on. No key, or a refused one, is Community. */
export function planFromKey(text: string | undefined, keySource: KeySource): Plan {
  const community: Plan = {
    edition: "community",
    features: [],
    quotas: EDITION_QUOTAS.community,
    holder: null,
    updatesUntil: null,
    keyProblem: null,
    keySource: null,
  };
  if (!text) return community;
  const check = checkKey(text);
  if (!check.ok) return { ...community, keyProblem: check.message, keySource };
  const { licence } = check;
  return {
    edition: licence.edition,
    features: licence.features,
    quotas: { ...EDITION_QUOTAS[licence.edition], ...licence.quotas },
    holder: { name: licence.name, email: licence.email },
    updatesUntil: licence.updatesUntil,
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
  if (stored) return planFromKey(stored.key, "app");
  const setting = process.env.TAKEWON_LICENSE_KEY?.trim();
  return planFromKey(setting || undefined, setting ? "setting" : null);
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
  if (await hasFeature(ctx, feature)) return;
  throw new ConvexError({
    code: "needs_licence",
    feature,
    message: needsLicence(feature),
  });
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
