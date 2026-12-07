"use client";

import { api } from "@convex/_generated/api";
import { FEATURE_LABELS, type Feature, REGISTERED_FEATURES } from "@takewon/license";
import { useQuery } from "convex/react";
import { Lock } from "lucide-react";
import Link from "next/link";

import { day, PLANS_URL, versionsUntil } from "@/components/settings/plan-card";
import { Button } from "@/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";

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

/** What a locked prompt says for each feature: the action first, then what it gives. */
export const FEATURE_PITCH: Record<Feature, { title: string; benefit: string }> = {
  automation_folders: {
    title: "Get a Free Key to Sort Automations into Folders",
    benefit: "Keep automations in folders instead of one long list.",
  },
  run_history_search: {
    title: "Get a Free Key to Search Run History",
    benefit: "Find a past run without scrolling through the whole list.",
  },
  sharing: {
    title: "Upgrade to Work as a Team",
    benefit: "Invite people to your team and share automations and files with them.",
  },
  team_projects: {
    title: "Upgrade to Run More Than One Team",
    benefit: "Keep a separate team for each client or brand, each with its own people and files.",
  },
  approvals: {
    title: "Upgrade to Choose Who Approves",
    benefit: "Name the teammates who check a run before it carries on.",
  },
  client_review: {
    title: "Upgrade to Send Work for Client Review",
    benefit: "Share a link so a client can watch a clip and approve it or ask for changes.",
  },
};

/**
 * The prompt beside a control the copy's edition leaves out: what upgrading lets you do,
 * what that gives, and where to see plans. The control itself stays in view, disabled, so
 * people see it exists. `id` names the title, for the control's aria-describedby.
 */
export function LockedFeature({ lock, id }: { lock: FeatureLock; id?: string }) {
  if (lock.updatesEnded !== null)
    return <UpdatesEnded lock={lock} until={lock.updatesEnded} id={id} />;
  const pitch = FEATURE_PITCH[lock.feature];
  const free = (REGISTERED_FEATURES as readonly Feature[]).includes(lock.feature);
  return (
    <Item variant="muted" size="sm" data-locked-feature>
      <ItemMedia variant="icon">
        <Lock aria-hidden />
      </ItemMedia>
      <ItemContent className="min-w-48">
        <ItemTitle id={id} className="line-clamp-none">
          {pitch.title}
        </ItemTitle>
        <ItemDescription className="line-clamp-none">
          {pitch.benefit}
          {!lock.canChange && " Ask the person who runs this copy of takewon to upgrade it."}
        </ItemDescription>
      </ItemContent>
      {lock.canChange && (
        <ItemActions>
          <Button asChild variant="ghost" size="sm">
            <Link href={PLAN_PAGE}>Enter Licence Key</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={PLANS_URL} target="_blank" rel="noreferrer">
              {free ? "Get a Free Key" : "View Plans"}
            </a>
          </Button>
        </ItemActions>
      )}
    </Item>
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
