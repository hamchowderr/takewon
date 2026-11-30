"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { FileVideo } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { ItemBadge, ItemList, ItemRow, MetaLine, Pager, usePages } from "@/components/ui/item-list";
import { errorMessage, formatDuration, stepHref, stepTitle } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";
import { dayAndTime, exactly } from "@/lib/when";

import { JobResult } from "./job-result";
import { StatusBadge } from "./status-badge";
import { waitingWords } from "./waiting-words";

/** A job's name: a video from a pasted link is its platform and "Import", other jobs their step. */
function jobTitle(job: { stepId: string; link: { site: string } | null }) {
  return job.link ? `${job.link.site} Import` : stepTitle(job.stepId);
}

const startedAt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

type Show = "hand" | "all";

/** What a job not run by hand was made for, in the Everything view. */
const MADE_FOR: Record<string, string> = {
  library: "Made for your Library",
  look: "Made to study a look",
  storyboard: "Made for a storyboard video",
  preview: "Made for a clip preview",
};

export function JobsView() {
  const team = useActiveTeam();
  const router = useRouter();
  const pathname = usePathname();
  const show: Show = useSearchParams().get("show") === "all" ? "all" : "hand";
  const jobs = useQuery(api.jobs.list, { organizationId: team.id, show });
  const [openId, setOpenId] = useState<Id<"jobs"> | null>(null);
  const open = jobs?.find((job) => job._id === openId) ?? null;
  const { shown, pager } = usePages(jobs ?? [], show === "all" ? "jobs-all" : "jobs");
  const bringIn = useMutation(api.links.bringIn);
  // A link that could not be brought in is tried again as a new job.
  async function tryAgain(url: string) {
    try {
      await bringIn({ organizationId: team.id, url });
      setOpenId(null);
      toast.success("Trying again. It shows in the Library once it is in.");
    } catch (caught) {
      toast.error(errorMessage(caught, "The link could not be brought in. Try again."));
    }
  }

  function choose(next: Show) {
    setOpenId(null);
    router.replace(next === "all" ? `${pathname}?show=all` : pathname);
  }

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Jobs</h1>
        <p className="text-muted-foreground max-w-prose text-sm">
          {show === "hand"
            ? "Steps you ran by hand from Steps, newest first. What your automations ran is on "
            : "Every step sent for processing, newest first, including the ones your automations ran. Each of those is also on "}
          <Link href="/runs" className="text-foreground underline-offset-4 hover:underline">
            Runs
          </Link>
          .
        </p>
      </div>

      <div role="tablist" aria-label="Show" className="flex flex-wrap gap-1.5">
        {(["hand", "all"] as const).map((each) => (
          <button
            key={each}
            type="button"
            role="tab"
            aria-selected={show === each}
            onClick={() => choose(each)}
            className={cn(
              "focus-visible:ring-ring/50 inline-flex h-8 pointer-coarse:h-10 items-center rounded-full px-3 text-sm outline-none transition-colors focus-visible:ring-3",
              show === each
                ? "bg-foreground text-background"
                : "bg-surface text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {each === "hand" ? "Run By Hand" : "Everything"}
          </button>
        ))}
      </div>

      {jobs === undefined ? (
        <Skeleton className="h-48 rounded-xl" />
      ) : jobs.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-xl bg-surface p-6">
          <p className="text-muted-foreground text-sm">
            {show === "hand"
              ? "You haven't run a step by hand yet. Pick a step and try it on a sample file."
              : "Nothing has run yet. Pick a step and try it on a sample file."}
          </p>
          <Button asChild size="sm">
            <Link href="/steps">Browse steps</Link>
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <ItemList label="Jobs">
            {shown.map((job) => {
              const title = jobTitle(job);
              const files = job.outputs.length;
              return (
                <ItemRow
                  key={job._id}
                  data-job={job._id}
                  name={title}
                  onOpen={() => setOpenId(job._id)}
                  openLabel={`${title} job, started ${startedAt.format(job._creationTime)}`}
                  meta={
                    <MetaLine>
                      <span title={exactly(job._creationTime)}>
                        Started {dayAndTime(job._creationTime)}
                      </span>
                      {job.finishedAt && job.startedAt && (
                        <span>Took {formatDuration(job.finishedAt - job.startedAt)}</span>
                      )}
                      {job.waiting && <span>{waitingWords(job.waiting)}</span>}
                      {job.run ? (
                        <Link
                          href={`/automations/${job.run.automationId}/runs/${job.run.runId}`}
                          className="relative z-10 underline-offset-4 hover:underline"
                        >
                          Part of a run of {job.run.automationName ?? "an automation"}
                        </Link>
                      ) : (
                        job.madeFor && MADE_FOR[job.madeFor] && <span>{MADE_FOR[job.madeFor]}</span>
                      )}
                    </MetaLine>
                  }
                  badges={
                    <>
                      {files > 0 && (
                        <ItemBadge title={files === 1 ? "1 file made" : `${files} files made`}>
                          <FileVideo aria-hidden="true" />
                          {files}
                          <span className="sr-only">{files === 1 ? " file" : " files"}</span>
                        </ItemBadge>
                      )}
                      <StatusBadge status={job.status} />
                    </>
                  }
                  menuLabel={`More for the ${title} job`}
                  menu={
                    <>
                      <DropdownMenuItem onSelect={() => setOpenId(job._id)}>
                        View details
                      </DropdownMenuItem>
                      {job.run && (
                        <DropdownMenuItem asChild>
                          <Link href={`/automations/${job.run.automationId}/runs/${job.run.runId}`}>
                            View the run
                          </Link>
                        </DropdownMenuItem>
                      )}
                      {job.link ? (
                        <DropdownMenuItem onSelect={() => void tryAgain(job.link!.url)}>
                          Try again
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem asChild>
                          <Link href={stepHref(job.stepId)}>Run this step again</Link>
                        </DropdownMenuItem>
                      )}
                    </>
                  }
                />
              );
            })}
          </ItemList>
          <Pager {...pager} noun="jobs" />
        </div>
      )}

      <Sheet open={open !== null} onOpenChange={(next) => !next && setOpenId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          {open && (
            <>
              <SheetHeader>
                <SheetTitle>{jobTitle(open)}</SheetTitle>
                <SheetDescription>Started {startedAt.format(open._creationTime)}</SheetDescription>
              </SheetHeader>
              <div className="flex flex-col gap-6 px-4 pb-6">
                <JobResult jobId={open._id} />
                {open.link ? (
                  <>
                    <p className="text-muted-foreground text-sm break-all">
                      <a
                        href={open.link.url}
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-2"
                      >
                        {open.link.url}
                      </a>
                    </p>
                    {open.status === "failed" && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="self-start"
                        onClick={() => void tryAgain(open.link!.url)}
                      >
                        Try again
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    <div className="flex flex-col gap-2">
                      <h3 className="text-sm font-medium">Input</h3>
                      <pre className="bg-surface max-h-72 overflow-auto rounded-lg p-3 text-xs">
                        {JSON.stringify(open.input, null, 2)}
                      </pre>
                    </div>
                    <Button asChild variant="outline" size="sm" className="self-start">
                      <Link href={stepHref(open.stepId)}>Run this step again</Link>
                    </Button>
                  </>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
