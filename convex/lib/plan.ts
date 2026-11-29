import { ConvexError } from "convex/values";
import {
  type Edition,
  EDITION_QUOTAS,
  type Feature,
  FEATURE_LABELS,
  editionHas,
  type Quotas,
  UNLIMITED,
} from "@takewon/license";

/**
 * Which Takewon edition this copy runs as, for the paid features (code under `.paid.`
 * files and `paid` folders, licensed by LICENSE_PAID.md).
 *
 * Licence keys are not checked yet, so nothing is locked: while `LICENSE_GATES` is unset
 * every feature is on, as it is for everyone in the beta. With `LICENSE_GATES=on` a copy
 * without a key runs as the free Community edition, which is how gates are tried before
 * keys ship (`npx convex env set LICENSE_GATES on`).
 */
export function licenseEdition(): Edition {
  return process.env.LICENSE_GATES === "on" ? "community" : "paid";
}

/** Whether this copy may use a feature. */
export function hasFeature(feature: Feature): boolean {
  return editionHas(licenseEdition(), feature);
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
  return EDITION_QUOTAS[licenseEdition()];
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
  return `${FEATURE_LABELS[feature]} needs a Takewon licence key.`;
}
