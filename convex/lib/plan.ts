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
import { getEdition } from "./edition";

/**
 * Which takewon edition this copy runs as, for the paid features (code under `.paid.`
 * files and `paid` folders, licensed by LICENSE_PAID.md).
 *
 * While `LICENSE_GATES` is unset every feature is on, as it is for everyone in the beta,
 * and on the hosted edition every feature is on until hosted plans ship. With
 * `LICENSE_GATES=on` a self-hosted copy runs as what its licence key (the Convex setting
 * `TAKEWON_LICENSE_KEY`) says, or as the free Community edition without a valid key. The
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
  /** Why the key in TAKEWON_LICENSE_KEY was refused, when it was. */
  keyProblem: string | null;
};

const ALL_ON: Plan = {
  edition: "paid",
  features: EDITION_FEATURES.paid,
  quotas: EDITION_QUOTAS.paid,
  holder: null,
  updatesUntil: null,
  keyProblem: null,
};

// Ed25519 checks are cheap, but every gated call asks; one key text is checked once.
let checked: { text: string; result: KeyCheck } | null = null;

function checkKey(text: string): KeyCheck {
  if (checked?.text !== text) checked = { text, result: verifyKey(text, PUBLIC_KEYS) };
  return checked.result;
}

/** What this copy may use right now. */
export function currentPlan(): Plan {
  if (process.env.LICENSE_GATES !== "on" || getEdition() === "hosted") return ALL_ON;
  const community: Plan = {
    edition: "community",
    features: [],
    quotas: EDITION_QUOTAS.community,
    holder: null,
    updatesUntil: null,
    keyProblem: null,
  };
  const text = process.env.TAKEWON_LICENSE_KEY?.trim();
  if (!text) return community;
  const check = checkKey(text);
  if (!check.ok) return { ...community, keyProblem: check.message };
  const { licence } = check;
  return {
    edition: licence.edition,
    features: licence.features,
    quotas: { ...EDITION_QUOTAS[licence.edition], ...licence.quotas },
    holder: { name: licence.name, email: licence.email },
    updatesUntil: licence.updatesUntil,
    keyProblem: null,
  };
}

/** The edition this copy runs as. */
export function licenseEdition(): Edition {
  return currentPlan().edition;
}

/** Whether this copy may use a feature. */
export function hasFeature(feature: Feature): boolean {
  return currentPlan().features.includes(feature);
}

/** Refuses a paid or registered feature the copy's edition does not include. */
export function requireFeature(feature: Feature): void {
  if (hasFeature(feature)) return;
  throw new ConvexError({
    code: "needs_licence",
    feature,
    message: needsLicence(feature),
  });
}

/** The numbers this copy's edition allows (people per team, teams per person). */
export function licenseQuotas(): Quotas {
  return currentPlan().quotas;
}

/** Better Auth's limit on people in one team: its own default of 100 when there is no limit. */
export function membersPerTeamLimit(): number {
  const { membersPerTeam } = licenseQuotas();
  return membersPerTeam === UNLIMITED ? 100 : membersPerTeam;
}

/** Better Auth's limit on teams one person can make, or undefined for no limit. */
export function teamsPerUserLimit(): number | undefined {
  const { teamsPerUser } = licenseQuotas();
  return teamsPerUser === UNLIMITED ? undefined : teamsPerUser;
}

/** The message for a paid feature the copy's edition does not include. */
export function needsLicence(feature: Feature): string {
  return `${FEATURE_LABELS[feature]} needs a takewon licence key.`;
}
