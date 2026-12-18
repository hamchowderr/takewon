"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { explainFailure } from "@takewon/automation-core";
import { useQuery } from "convex/react";

import { ItemList, ItemRow, MetaLine } from "@/components/ui/item-list";
import { Skeleton } from "@/components/ui/skeleton";
import { RUN_TRIGGER_LABELS } from "@/lib/automations";
import { formatDuration } from "@/lib/catalog";
import { dayAndTime, exactly } from "@/lib/when";

import { RunStatusBadge } from "./run-status";

/**
 * An automation's own runs, newest first, as the same soft rows as the Runs page: the day
 * and time each started, what started it and how long it took, with its state on the right.
 */
export function RunsList({ automationId }: { automationId: Id<"automations"> }) {
  const runs = useQuery(api.automations.runs.listForAutomation, { automationId });
  if (runs === undefined) return <Skeleton className="h-40 rounded-xl" />;
  if (runs.length === 0) {
    return (
      <p className="text-muted-foreground bg-surface rounded-xl p-6 text-sm">
        This automation has not run yet. Press Run now to try it.
      </p>
    );
  }
  return (
    <ItemList label="Runs of this automation">
      {runs.map((run) => {
        const started = dayAndTime(run.startedAt);
        const reason =
          run.status === "failed" && run.error ? explainFailure(run.error).reason : null;
        return (
          <ItemRow
            key={run._id}
            data-run={run._id}
            name={started}
            href={`/automations/${automationId}/runs/${run._id}`}
            openLabel={`Open the run from ${started}`}
            meta={
              <>
                <MetaLine>
                  <span title={exactly(run.startedAt)}>
                    {run.testOf ? `Test of ${run.testOf}` : RUN_TRIGGER_LABELS[run.triggerKind]}
                  </span>
                  {run.finishedAt && (
                    <span>Took {formatDuration(run.finishedAt - run.startedAt)}</span>
                  )}
                  {run.retries > 0 && (
                    <span>
                      {run.retries === 1 ? "Tried again once" : `Tried again ${run.retries} times`}
                    </span>
                  )}
                </MetaLine>
                {reason && (
                  <p className="text-muted-foreground truncate text-[0.8125rem]" title={reason}>
                    {reason}
                  </p>
                )}
              </>
            }
            badges={<RunStatusBadge status={run.status} partly={run.partly} />}
          />
        );
      })}
    </ItemList>
  );
}
