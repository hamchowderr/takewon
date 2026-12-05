"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  ArrowRight,
  CircleAlert,
  CircleCheck,
  Hourglass,
  Play,
  TriangleAlert,
  X,
} from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";

import { RunStatusBadge } from "@/components/automations/run-status";
import { FailureText } from "@/components/failure-text";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { readStored, writeStored } from "@/lib/stored";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";
import { dayAndTime } from "@/lib/when";

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

function Section({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const id = `home-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className={cn("grid content-start gap-3", className)}>
      <div className="flex items-center justify-between gap-3">
        <h2 id={id} className="text-sm font-medium">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function HomeView() {
  const team = useActiveTeam();
  const summary = useQuery(api.home.summary, { organizationId: team.id });
  const approvals = useQuery(api.runs.waitingApprovals, { organizationId: team.id });
  const connections = useQuery(api.toolkitConnections.list, { organizationId: team.id });
  const loading = summary === undefined || approvals === undefined;
  // Processing that stopped answering is the only part of the toolkit Home ever mentions;
  // everything else about it lives in Settings.
  const processing = connections?.[0];
  const processingDown =
    connections !== undefined && (processing === undefined || processing.status !== "ok");
  const needsYou =
    (approvals?.length ?? 0) + (summary?.failures.length ?? 0) + (processingDown ? 1 : 0);

  return (
    <>
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{team.name}</h1>
        {summary === undefined ? (
          <Skeleton className="h-5 w-72" />
        ) : (
          <p className="text-muted-foreground text-sm text-pretty" data-testid="home-week">
            {weekSentence(summary)}
          </p>
        )}
      </div>

      {loading ? (
        <div className="grid gap-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[0, 1, 2, 3].map((n) => (
              <Skeleton key={n} className="h-24 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-64 rounded-xl" />
        </div>
      ) : (
        // Like a dashboard: getting started while anything is left, the week's figures in one
        // strip, then what needs you and the latest runs, full width. No side column.
        <div className="reveal grid min-w-0 content-start gap-8">
          <GettingStarted teamId={team.id} setup={summary.setup} />
          <section aria-labelledby="home-this-week" className="grid gap-3">
            <h2 id="home-this-week" className="sr-only">
              This week
            </h2>
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Runs" value={summary.week.runs} line="This week" icon={Play} />
              <Stat
                label="Finished"
                value={summary.week.done}
                line={`${plural(summary.automations.on, "automation")} on`}
                icon={CircleCheck}
              />
              <Stat
                label="Failed"
                value={summary.week.failed}
                line={summary.week.failed > 0 ? "Pick them up below" : "Nothing failed"}
                icon={TriangleAlert}
                tone={summary.week.failed > 0}
              />
              <Stat
                label="Waiting for you"
                value={approvals.length}
                line={approvals.length > 0 ? "Approvals to give" : "Nothing to approve"}
                icon={Hourglass}
              />
            </dl>
          </section>

          <div className="grid min-w-0 content-start gap-8">
            {needsYou > 0 && (
              <Section
                title="Needs you"
                action={
                  summary.failures.length > 0 && (
                    <Button asChild variant="ghost" size="sm">
                      <Link href="/runs?show=failed" transitionTypes={["nav-forward"]}>
                        Pick up failed runs
                        <ArrowRight />
                      </Link>
                    </Button>
                  )
                }
              >
                <ul className="grid gap-2">
                  {processingDown && (
                    <li className="bg-surface flex items-center gap-3 rounded-xl px-4 py-3">
                      <CircleAlert
                        className="text-destructive size-4 shrink-0"
                        aria-hidden="true"
                      />
                      <p className="min-w-0 flex-1 text-sm" data-testid="processing-status">
                        {processing === undefined
                          ? "Video processing is not set up yet."
                          : processing.ours
                            ? "Video processing is not answering right now. We're on it."
                            : "Video processing is not answering."}
                      </p>
                      {!processing?.ours && (
                        <Button asChild variant="outline" size="sm">
                          <Link href="/settings/toolkit" transitionTypes={["nav-forward"]}>
                            Open settings
                          </Link>
                        </Button>
                      )}
                    </li>
                  )}
                  {approvals.map((approval) => (
                    <li
                      key={approval.runStepId}
                      className="bg-surface flex items-center gap-3 rounded-xl px-4 py-3"
                    >
                      <Hourglass
                        className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm">
                          <span className="font-medium">{approval.automationName}</span>{" "}
                          {approval.toolAsk
                            ? `wants to use ${approval.toolAsk.title}`
                            : "is waiting for approval"}
                          {approval.forYou && approval.asked.length > 0 && (
                            <span className="ml-2 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-xs text-amber-700 dark:text-amber-300">
                              Asks you
                            </span>
                          )}
                        </p>
                        {approval.waitingSince && (
                          <p className="text-muted-foreground text-xs">
                            Since {dayAndTime(approval.waitingSince)}
                          </p>
                        )}
                      </div>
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
                  {summary.failures.map((run) => (
                    <li
                      key={run.runId}
                      className="bg-surface flex items-center gap-3 rounded-xl px-4 py-3"
                    >
                      <TriangleAlert
                        className="text-destructive size-4 shrink-0"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm">
                          <span className="font-medium">{run.automationName}</span> failed
                          {run.startedWith && <> on {run.startedWith}</>}
                          <span className="text-muted-foreground">
                            {" "}
                            · {dayAndTime(run.startedAt)}
                          </span>
                        </p>
                        {run.error && (
                          <FailureText
                            className="text-muted-foreground line-clamp-1 text-xs"
                            text={run.error}
                          />
                        )}
                      </div>
                      <Button asChild variant="outline" size="sm">
                        <Link
                          href={`/automations/${run.automationId}/runs/${run.runId}`}
                          transitionTypes={["nav-forward"]}
                        >
                          See what happened
                        </Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              </Section>
            )}

            <Section
              title="Latest runs"
              action={
                summary.recentRuns.length > 0 && (
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/runs" transitionTypes={["nav-forward"]}>
                      All runs
                      <ArrowRight />
                    </Link>
                  </Button>
                )
              }
            >
              {summary.recentRuns.length === 0 ? (
                <p className="bg-surface text-muted-foreground rounded-xl px-4 py-6 text-sm text-pretty">
                  Nothing has run yet. Runs show up here as soon as an automation starts, with what
                  it was working on.
                </p>
              ) : (
                <div className="bg-surface overflow-hidden rounded-xl px-2">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-muted-foreground text-xs font-normal">
                          Automation
                        </TableHead>
                        <TableHead className="text-muted-foreground hidden text-xs font-normal sm:table-cell">
                          Started
                        </TableHead>
                        <TableHead className="text-muted-foreground text-right text-xs font-normal">
                          Status
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {summary.recentRuns.map((run) => (
                        <TableRow key={run.runId} className="hover:bg-muted relative">
                          <TableCell className="max-w-0 w-full py-2.5">
                            {/* The link covers the whole row, so any part of it opens the run. */}
                            <Link
                              href={`/automations/${run.automationId}/runs/${run.runId}`}
                              transitionTypes={["nav-forward"]}
                              className="focus-visible:ring-ring/50 flex min-w-0 flex-col rounded-md outline-none after:absolute after:inset-0 focus-visible:ring-3"
                            >
                              <span className="truncate text-sm font-medium">
                                {run.automationName}
                              </span>
                              <span className="text-muted-foreground truncate text-xs">
                                {run.startedWith ?? "Started without a file"}
                                <span className="sm:hidden"> · {dayAndTime(run.startedAt)}</span>
                              </span>
                            </Link>
                          </TableCell>
                          <TableCell className="text-muted-foreground hidden text-xs sm:table-cell">
                            {dayAndTime(run.startedAt)}
                          </TableCell>
                          <TableCell className="text-right">
                            <RunStatusBadge status={run.status} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Section>
          </div>
        </div>
      )}
    </>
  );
}

type Summary = FunctionReturnType<typeof api.home.summary>;

function weekSentence(summary: Summary) {
  const { automations, week } = summary;
  if (automations.total === 0)
    return "No automations yet. Start from a template on the Automations page.";
  const on =
    automations.on === 0
      ? "None of your automations are on yet."
      : `${plural(automations.on, "automation")} on.`;
  if (week.runs === 0) return `${on} Nothing has run this week.`;
  const failed = week.failed > 0 ? `, ${week.failed} failed` : "";
  return `${on} ${plural(week.runs, "run")} this week${failed}.`;
}

function Stat({
  label,
  value,
  line,
  icon: Icon,
  tone = false,
}: {
  label: string;
  value: number;
  line: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: boolean;
}) {
  return (
    <div className="bg-surface flex flex-col gap-1 rounded-xl px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <dt className="text-muted-foreground text-xs">{label}</dt>
        <Icon
          className={cn("text-muted-foreground size-4", tone && "text-destructive")}
          aria-hidden="true"
        />
      </div>
      <dd className={cn("text-2xl font-semibold tabular-nums", tone && "text-destructive")}>
        {value}
      </dd>
      <dd className="text-muted-foreground truncate text-xs">{line}</dd>
    </div>
  );
}

/** Hidden for this team in this browser once its person closes it. */
const hiddenKey = (teamId: string) => `home-getting-started-hidden:${teamId}`;
const hideListeners = new Set<() => void>();
// When storage is blocked, a closed banner stays closed for this visit.
const hiddenThisVisit = new Set<string>();

function isHidden(teamId: string) {
  if (hiddenThisVisit.has(teamId)) return true;
  try {
    return readStored(hiddenKey(teamId)) === "1";
  } catch {
    return false;
  }
}

function hide(teamId: string) {
  try {
    writeStored(hiddenKey(teamId), "1");
  } catch {
    hiddenThisVisit.add(teamId);
  }
  for (const listener of hideListeners) listener();
}

function onHideChange(listener: () => void) {
  hideListeners.add(listener);
  return () => {
    hideListeners.delete(listener);
  };
}

function GettingStarted({ teamId, setup }: { teamId: string; setup: Summary["setup"] }) {
  const hidden = useSyncExternalStore(
    onHideChange,
    () => isHidden(teamId),
    () => false,
  );
  // Only what a person does in the app. Connecting video processing is done for them, or in
  // Settings by those who run their own.
  const steps = [
    { done: setup.goals, label: "Tell us what you make", href: "/get-started" },
    { done: setup.brand, label: "Add your logo", href: "/brand" },
    { done: setup.automationOn, label: "Switch on an automation", href: "/automations/new" },
    { done: setup.firstRun, label: "See your first run finish", href: "/library" },
  ];
  const done = steps.filter((step) => step.done).length;
  if (done === steps.length || hidden) return null;
  const title = `Getting started, ${done} of ${steps.length} done`;
  return (
    <section
      aria-label={title}
      className="bg-surface flex flex-col gap-3 rounded-xl px-4 py-3 md:flex-row md:items-center md:gap-6"
    >
      <div className="flex min-w-48 flex-col gap-2">
        <h2 className="text-sm font-medium">{title}</h2>
        <div
          role="progressbar"
          aria-label="Getting started"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={done}
          className="bg-background h-1.5 overflow-hidden rounded-full"
        >
          <div
            className="bg-primary h-full rounded-full transition-[width]"
            style={{ width: `${(done / steps.length) * 100}%` }}
          />
        </div>
      </div>
      <ol className="flex min-w-0 flex-1 flex-wrap gap-2">
        {steps
          .filter((step) => !step.done)
          .map((step) => (
            <li key={step.label}>
              <Button asChild variant="outline" size="sm">
                <Link href={step.href} transitionTypes={["nav-forward"]}>
                  {step.label}
                  <ArrowRight />
                </Link>
              </Button>
            </li>
          ))}
      </ol>
      <Button
        variant="ghost"
        size="icon"
        className="self-end md:self-center"
        onClick={() => hide(teamId)}
      >
        <X />
        <span className="sr-only">Hide getting started</span>
      </Button>
    </section>
  );
}
