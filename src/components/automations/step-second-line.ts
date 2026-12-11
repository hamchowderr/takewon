import { BRAND_WORDS } from "@takewon/automation-core";

import type { ShownStepStatus } from "./run-status";

type BrandKey = keyof typeof BRAND_WORDS;

/** What a step tile says under its name, first match wins. */
export function secondLine({
  node,
  status,
  jobCount,
  note,
  ways,
  kindName,
  missing,
  missingBrand,
  waitsFor,
}: {
  node: { kind: string; off?: boolean };
  status?: ShownStepStatus;
  /** How many jobs the step fanned out to, in a run. */
  jobCount?: number;
  /** In a run: what happened here in a few words. */
  note?: string;
  ways: readonly string[];
  /** The kind of step, said when there is nothing more to say. */
  kindName: string;
  missing: string[];
  missingBrand: BrandKey[];
  waitsFor: BrandKey | null;
}): string {
  if (node.off) return "Turned off";
  if (note) return note;
  const fannedOut = (jobCount ?? 0) > 1 && status && status !== "pending" && ways.length === 0;
  if (fannedOut) return `${jobCount} ${node.kind === "clips" ? "clips" : "files"}`;
  if (missingBrand.length > 0) return `Needs your ${BRAND_WORDS[missingBrand[0]]}`;
  if (missing.length > 0) return "Needs settings";
  if (waitsFor) return `Passed over until you add ${BRAND_WORDS[waitsFor]}`;
  return kindName;
}
