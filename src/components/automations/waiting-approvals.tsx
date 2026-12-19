"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { Hourglass } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { LIST_ROW, LIST_ROWS } from "@/components/ui/item-list";

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Runs paused on an approval step, each with a way to review it. */
export function WaitingApprovals({ organizationId }: { organizationId: string }) {
  const approvals = useQuery(api.automations.runs.waitingApprovals, { organizationId });
  if (!approvals || approvals.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-surface p-4">
      <h2 className="flex items-center gap-2 text-sm font-medium">
        <Hourglass className="size-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        Waiting for approval
      </h2>
      <ul className={LIST_ROWS}>
        {approvals.map((approval) => (
          <li
            key={approval.runStepId}
            className={`${LIST_ROW} flex items-center justify-between gap-3`}
          >
            <span className="min-w-0 truncate text-sm">
              {approval.automationName}
              {approval.waitingSince && (
                <span className="text-muted-foreground">
                  {" "}
                  since {when.format(approval.waitingSince)}
                </span>
              )}
              {approval.forYou && approval.asked.length > 0 && (
                <span className="ml-2 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-xs text-amber-700 dark:text-amber-300">
                  Asks you
                </span>
              )}
              {approval.decideBy !== null && (
                <span className="text-muted-foreground block text-xs">
                  {approval.whenTimeUp === "approve" ? "Approves" : "Rejects"} by itself at{" "}
                  {when.format(approval.decideBy)}
                </span>
              )}
            </span>
            <Button asChild variant="outline" size="sm">
              <Link
                href={`/automations/${approval.automationId}/runs/${approval.runId}`}
                transitionTypes={["nav-forward"]}
              >
                Review
              </Link>
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
