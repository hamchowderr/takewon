"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useQuery } from "convex/react";
import { ChevronDown } from "lucide-react";

import { siteForLink } from "@convex/lib/cookiesTxt";

import { FailureText } from "@/components/failure-text";
import { WithSettingsLink } from "@/components/uploads/paste-link";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDuration } from "@/lib/catalog";

import { MediaPreview } from "./media-preview";
import { StatusBadge } from "./status-badge";
import { waitingWords } from "./waiting-words";

const WAITING = {
  queued: "Sending the job.",
  running: "Working on it. This updates by itself when it finishes.",
} as const;

/** One job, live: its status, then its files and data once the toolkit reports back. */
export function JobResult({ jobId }: { jobId: Id<"jobs"> }) {
  const job = useQuery(api.automations.jobs.get, { jobId });

  if (job === undefined) return <Skeleton className="h-24 rounded-lg" />;
  if (job === null) return <p className="text-muted-foreground text-sm">This job is gone.</p>;

  const took =
    job.finishedAt && job.startedAt ? formatDuration(job.finishedAt - job.startedAt) : null;
  const hasData = job.result !== undefined && typeof job.result !== "string";

  return (
    <div className="flex flex-col gap-4" aria-live="polite">
      <div className="flex items-center gap-3">
        <StatusBadge status={job.status} />
        {took && <span className="text-muted-foreground text-sm">Took {took}</span>}
      </div>

      {(job.status === "queued" || job.status === "running") && (
        <p className="text-muted-foreground text-sm">
          {(job.status === "queued" && waitingWords(job.waiting)) || WAITING[job.status]}
        </p>
      )}

      {job.status === "failed" &&
        (job.link ? (
          // Already in plain words, and the place it names opens right there.
          <p className="text-sm text-pretty">
            <WithSettingsLink
              text={job.error ?? ""}
              site={siteForLink(job.link.url) ?? undefined}
            />
          </p>
        ) : (
          <FailureText className="text-destructive text-sm" text={job.error} />
        ))}

      {job.outputs.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {job.outputs.map((url) => (
            <MediaPreview key={url} url={url} />
          ))}
        </div>
      )}

      {job.status === "done" && hasData && (
        <Collapsible defaultOpen={job.outputs.length === 0}>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="group text-muted-foreground -ml-2">
              Returned Data
              <ChevronDown
                aria-hidden
                className="transition-transform group-data-[state=open]:rotate-180"
              />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre className="bg-surface mt-2 max-h-96 overflow-auto rounded-lg p-3 text-xs">
              {JSON.stringify(job.result, null, 2)}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
