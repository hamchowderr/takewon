"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  type AutomationEdge,
  type AutomationNode,
  dollarsText,
  failsOver,
  waitsForRun,
} from "@takewon/automation-core";
import { useQuery } from "convex/react";
import { ArrowUpRight, MessagesSquare, Workflow } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { useFileName } from "@/components/jobs/media-preview";

import { FailureText } from "@/components/failure-text";
import { Button } from "@/components/ui/button";

import { formatDuration } from "@/lib/catalog";
import { cn } from "@/lib/utils";

import { RunStatusBadge, shownStatus } from "./run-status";
import { showsFiles, stepSentence } from "./step-sentence";

import { fileList, type RunDetails, type RunStep, waitingForOf } from "./run-steps-data";

/** Counts down to a step's next try. */
function RetryCountdown({ at }: { at: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = at - now;
  return <>{left > 0 ? `in ${formatDuration(left)}` : "now"}</>;
}

/** Points to the room an approval step opened, where the team can watch and comment first. */
export function ReviewLink({ runStepId }: { runStepId: Id<"runSteps"> }) {
  const reviewId = useQuery(api.review.reviews.forStep, { runStepId });
  if (!reviewId) return null;
  return (
    <Button asChild size="sm" variant="outline">
      <Link href={`/review/${reviewId}`} transitionTypes={["nav-forward"]}>
        <MessagesSquare />
        Open the review room
      </Link>
    </Button>
  );
}

/** Only what the step made: not what it handed on while off or after failing. */
export function filesMadeBy(node: AutomationNode, step: RunStep): string[] {
  const makes = showsFiles(node) || (node.kind === "automation" && waitsForRun(node));
  return makes && !node.off && step.status !== "failed" ? step.outputs : [];
}

/** How long a step took; under a second says nothing worth reading, so it is left out. */
function tookText(step: RunStep): string | null {
  if (!step.startedAt || !step.finishedAt) return null;
  const took = step.finishedAt - step.startedAt;
  return took >= 1000 ? formatDuration(took) : null;
}

/** A step's next try, counting down, or how many tries it used. */
export function RetryNotes({ step, retryLimit }: { step: RunStep; retryLimit: number }) {
  if (step.retryAt && step.status === "running") {
    return (
      <div data-retry="waiting" className="flex flex-col gap-0.5 text-sm">
        <p className="font-medium tabular-nums">
          Trying again <RetryCountdown at={step.retryAt} />, try {step.retries + 1} of{" "}
          {Math.max(retryLimit, step.retries) + 1}
        </p>
        {step.retryError && (
          <FailureText
            className="text-muted-foreground"
            lead="The last try failed: "
            text={step.retryError}
          />
        )}
      </div>
    );
  }
  if (step.retries === 0 || step.retryAt || step.status === "skipped") return null;
  const tries = step.retries + 1;
  const words =
    step.status === "done"
      ? `Worked on try ${tries}.`
      : step.status === "failed"
        ? `Gave up after ${tries} tries.`
        : `On try ${tries}.`;
  return (
    <p data-retry="used" className="text-muted-foreground text-sm">
      {words}
    </p>
  );
}

/** The line under a step's title: what it waits for, or what it did. */
export function rowSentence(
  node: AutomationNode,
  step: RunStep,
  run: RunDetails,
  byNode: Map<string, RunStep>,
): string {
  const waitingFor = waitingForOf(node, step, run, byNode);
  if (waitingFor.length > 0) return `Waiting for ${waitingFor.join(" and ")} to finish.`;
  return stepSentence(node, step, run.status, failsOver(node.id, run.edges as AutomationEdge[]));
}

/** What a step spent on AI, how long it took and its status, beside its title. */
export function StepAside({ step }: { step: RunStep }) {
  const took = tookText(step);
  return (
    <>
      {step.aiSpent ? (
        <span
          data-ai-spent="step"
          className="tabular-nums"
          title="What this step spent asking the AI"
        >
          AI {dollarsText(step.aiSpent)}
        </span>
      ) : null}
      {took && <span className="tabular-nums">{took}</span>}
      <RunStatusBadge status={shownStatus(step)} />
    </>
  );
}

/** A link to a run another run started, or was started by. */
export function StartedRunLink({
  run,
  lead = "Run of",
}: {
  run: RunDetails["startedRuns"][number];
  lead?: string;
}) {
  return (
    <Link
      href={`/automations/${run.automationId}/runs/${run.runId}`}
      className="hover:bg-muted -mx-1 inline-flex w-fit items-center gap-2 rounded-md px-1 py-0.5 text-sm"
      data-run-link={run.runId}
    >
      <Workflow className="text-muted-foreground size-4" aria-hidden="true" />
      <span>
        {lead} <span className="font-medium">{run.automationName}</span>
      </span>
      <RunStatusBadge status={run.status} />
      <ArrowUpRight className="text-muted-foreground size-3.5" aria-hidden="true" />
    </Link>
  );
}

/** One line of the run: an icon on the thread that joins the steps, what happened, and any detail below. */
export function Row({
  stepId,
  icon,
  title,
  sentence,
  got,
  aside,
  quiet = false,
  marked = false,
  last = false,
  children,
}: {
  stepId?: string;
  icon: React.ReactNode;
  title: string;
  sentence: React.ReactNode;
  /** The files that reached the step. */
  got?: string[];
  aside: React.ReactNode;
  quiet?: boolean;
  marked?: boolean;
  last?: boolean;
  children?: React.ReactNode;
}) {
  const nameOf = useFileName();
  return (
    <li
      data-step={stepId}
      data-marked={marked || undefined}
      className={cn(
        "relative grid scroll-mt-24 grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3 px-4 py-2.5 transition-colors duration-500",
        marked && "bg-primary/5",
      )}
    >
      {!last && (
        <span
          aria-hidden="true"
          className="bg-border absolute top-[2.875rem] -bottom-2.5 left-[2.125rem] w-px -translate-x-1/2"
        />
      )}
      <span
        className={cn(
          "bg-background relative grid size-9 place-items-center rounded-lg shadow-xs",
          quiet && "opacity-50",
        )}
      >
        {icon}
      </span>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1">
          <div className={cn("grid min-w-0 flex-1", quiet && "opacity-60")}>
            <h3 className="truncate text-sm font-medium">{title}</h3>
            {got && got.length > 0 && (
              <p
                className="text-muted-foreground truncate text-xs"
                data-got
                title={got.map(nameOf).join(", ")}
              >
                Got {fileList(got, nameOf)}
              </p>
            )}
            <p className="text-muted-foreground text-sm" data-note>
              {sentence}
            </p>
          </div>
          <div className="text-muted-foreground flex shrink-0 items-center gap-3 text-xs">
            {aside}
          </div>
        </div>
        {children}
      </div>
    </li>
  );
}
