import { ConvexError } from "convex/values";
import { type Edition, type Feature, FEATURE_LABELS, editionHas } from "@takewon/license";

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
    message: `${FEATURE_LABELS[feature]} needs a Takewon licence key.`,
  });
}
