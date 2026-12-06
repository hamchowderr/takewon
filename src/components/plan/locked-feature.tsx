"use client";

import { api } from "@convex/_generated/api";
import { FEATURE_LABELS, type Feature } from "@takewon/license";
import { useQuery } from "convex/react";
import { Lock } from "lucide-react";
import Link from "next/link";

import { day, PLANS_URL, versionsUntil } from "@/components/settings/plan-card";

/** Where the person who runs the copy enters a licence key. */
export const PLAN_PAGE = "/settings/plan";

export type FeatureLock = {
  feature: Feature;
  canChange: boolean;
  /** When the key covers the feature but this version came out after its updates ended. */
  updatesEnded: number | null;
};

/**
 * Whether this copy's edition leaves a feature out. Null while the plan loads, when the
 * feature is on, and on any copy that does not gate features (the hosted app, the beta), so
 * a control never shows a lock it would not enforce.
 */
export function useFeatureLock(feature: Feature): FeatureLock | null {
  const plan = useQuery(api.licence.get);
  if (!plan || plan.features.includes(feature)) return null;
  const ended = plan.updatesEnded !== null && plan.lockedByUpdates.includes(feature);
  return { feature, canChange: plan.canChange, updatesEnded: ended ? plan.updatesEnded : null };
}

/**
 * The line under a control the copy's edition leaves out: which feature it is, and where
 * to get or enter a key. The control itself stays in view, disabled, so people see it exists.
 */
export function LockedFeature({ lock, id }: { lock: FeatureLock; id?: string }) {
  if (lock.updatesEnded !== null)
    return <UpdatesEnded lock={lock} until={lock.updatesEnded} id={id} />;
  return (
    <p id={id} className="text-muted-foreground flex items-start gap-2 text-sm" data-locked-feature>
      <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>
        {FEATURE_LABELS[lock.feature]} needs a takewon licence key.{" "}
        {lock.canChange ? (
          <>
            <a
              href={PLANS_URL}
              target="_blank"
              rel="noreferrer"
              className="text-foreground underline underline-offset-2"
            >
              Get a Key
            </a>
            , then{" "}
            <Link href={PLAN_PAGE} className="text-foreground underline underline-offset-2">
              Enter It
            </Link>{" "}
            on Plan & Usage.
          </>
        ) : (
          "Ask the person who runs this copy of takewon to add one."
        )}
      </span>
    </p>
  );
}

const linkClass = "text-foreground underline underline-offset-2";

/** The line for a feature the key covers, in a version released after its updates ended. */
function UpdatesEnded({ lock, until, id }: { lock: FeatureLock; until: number; id?: string }) {
  return (
    <p id={id} className="text-muted-foreground flex items-start gap-2 text-sm" data-locked-feature>
      <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>
        {FEATURE_LABELS[lock.feature]} is off in this version: it came out after the licence
        key&apos;s updates ended on {day(until)}.{" "}
        {lock.canChange ? (
          <>
            Install one of the{" "}
            <a href={versionsUntil(until)} target="_blank" rel="noreferrer" className={linkClass}>
              Versions It Covers
            </a>
            , or{" "}
            <a href={PLANS_URL} target="_blank" rel="noreferrer" className={linkClass}>
              Renew Updates
            </a>
            .
          </>
        ) : (
          "Ask the person who runs this copy of takewon to renew its updates."
        )}
      </span>
    </p>
  );
}
