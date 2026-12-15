"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  type AutomationEdge,
  type AutomationNode,
  dollarsText,
  FAILURE_WAY,
  failsOver,
  waitsForRun,
} from "@takewon/automation-core";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowUpRight, Check, MessagesSquare, Workflow, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { OutputNamesProvider, useFileName } from "@/components/jobs/media-preview";

import { FailureText } from "@/components/failure-text";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import { nodeTitle, RUN_TRIGGER_LABELS } from "@/lib/automations";
import { formatDuration } from "@/lib/catalog";
import { cn } from "@/lib/utils";

import { AgentFiles } from "./agent-files";
import { AgentHistory } from "./agent-history";
import { AgentTestResult } from "./agent-test-result";
import { AgentToolAskCard, type ToolDecision } from "./agent-tool-ask";
import { ApprovalWaitingNote, decidedSentence } from "./approval-status.paid";
import { type WordFix, WordFixes } from "./word-fixes";
import { RunStatusBadge, shownStatus } from "./run-status";
import { StepFacts, StepFiles } from "./step-files";
import { StepLog } from "./step-log";
import { showsFiles, stepSentence, until } from "./step-sentence";
import { nodeLook } from "./node-look";
import { RUN_TRIGGER_ICONS } from "./node-look";
import { TRIGGER_ID } from "./node-look";
import { TRIGGER_TINT } from "./node-look";

export type RunDetails = NonNullable<FunctionReturnType<typeof api.runs.get>>;
type RunStep = RunDetails["steps"][number];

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
function ReviewLink({ runStepId }: { runStepId: Id<"runSteps"> }) {
  const reviewId = useQuery(api.reviews.forStep, { runStepId });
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

/**
 * What went along each line of a run, by "source>target": the files a finished step handed
 * on that way (for an If, only those that left by that way out), and the starting file
 * for lines from the trigger. Lines whose step has not finished are left out.
 */
export function passedAlong(run: {
  trigger: unknown;
  edges: { source: string; target: string; branch?: string }[];
  nodes: { id: string }[];
  steps: {
    nodeId: string;
    status: string;
    outputs: string[];
    branches?: Record<string, string[]>;
  }[];
}): Map<string, string[]> {
  const byNode = new Map(run.steps.map((step) => [step.nodeId, step]));
  const passed = new Map<string, string[]>();
  for (const edge of run.edges) {
    const from = byNode.get(edge.source);
    // A step that failed hands the files it was given to its way for when it fails.
    if (from?.status === "failed" && edge.branch === FAILURE_WAY) {
      passed.set(`${edge.source}>${edge.target}`, from.outputs);
      continue;
    }
    if (from?.status !== "done" || edge.branch === FAILURE_WAY) continue;
    const files = from.branches
      ? edge.branch
        ? (from.branches[edge.branch] ?? [])
        : Object.values(from.branches).flat()
      : from.outputs;
    passed.set(`${edge.source}>${edge.target}`, files);
  }
  // A run started with several files (a webhook's `files`) hands on all of them.
  const { file_url: fileUrl, files } = (run.trigger ?? {}) as {
    file_url?: unknown;
    files?: unknown;
  };
  const listed = Array.isArray(files)
    ? files.filter((url): url is string => typeof url === "string" && url !== "")
    : [];
  const starting =
    listed.length > 0 ? listed : typeof fileUrl === "string" && fileUrl ? [fileUrl] : [];
  const fed = new Set(run.edges.map((edge) => edge.target));
  for (const node of run.nodes) {
    if (fed.has(node.id)) continue;
    passed.set(`${TRIGGER_ID}>${node.id}`, starting);
  }
  return passed;
}

/** The files that reached a step, from every line into it. */
function receivedBy(nodeId: string, passed: Map<string, string[]>): string[] {
  return [...passed].flatMap(([key, files]) => (key.endsWith(`>${nodeId}`) ? files : []));
}

/** "a.mp4, b.mp4 and 3 more". */
function fileList(files: string[], nameOf: (url: string) => string): string {
  const names = files.slice(0, 2).map(nameOf);
  return files.length > 2
    ? `${names.join(", ")} and ${files.length - 2} more`
    : names.join(" and ");
}

/** Puts steps in the order the canvas reads, left to right and then top to bottom. */
function inCanvasOrder(nodes: AutomationNode[]): AutomationNode[] {
  return [...nodes].sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y);
}

/** "3 done, 1 skipped": the run at a glance. */
function tally(steps: RunStep[]): string {
  const words: [string, string][] = [
    ["done", "done"],
    ["running", "running"],
    ["waiting_approval", "waiting for approval"],
    ["failed", "failed"],
    ["skipped", "skipped"],
    ["pending", "not reached"],
  ];
  return words
    .map(([status, word]) => [steps.filter((step) => step.status === status).length, word] as const)
    .filter(([count]) => count > 0)
    .map(([count, word]) => `${count} ${word}`)
    .join(", ");
}

type OnDecide = (runStepId: Id<"runSteps">, approved: boolean, decision?: ToolDecision) => void;

/**
 * The steps a step joining others is still waiting for, by title: only while it waits and
 * some, not all, of the steps into it have finished.
 */
export function waitingForOf(
  node: { id: string },
  step: { status: string },
  run: Pick<RunDetails, "edges" | "nodes">,
  byNode: Map<string, { status: string }>,
): string[] {
  if (step.status !== "pending") return [];
  const sources = (run.edges as AutomationEdge[])
    .filter((edge) => edge.target === node.id)
    .map((edge) => edge.source);
  const unfinished = sources.filter((source) =>
    ["pending", "running", "waiting_approval"].includes(byNode.get(source)?.status ?? ""),
  );
  if (sources.length < 2 || unfinished.length === sources.length) return [];
  return unfinished.flatMap((source) => {
    const other = run.nodes.find((candidate) => candidate.id === source);
    return other ? [nodeTitle(other as AutomationNode)] : [];
  });
}

/** Only what the step made: not what it handed on while off or after failing. */
function filesMadeBy(node: AutomationNode, step: RunStep): string[] {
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
function RetryNotes({ step, retryLimit }: { step: RunStep; retryLimit: number }) {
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

/** Who decided an approval, once the step is done (or failed on a person's no). */
function DecidedNote({ step }: { step: RunStep }) {
  const approval = step.approval;
  if (!approval) return null;
  const done = step.status === "done";
  const shown = done || (step.status === "failed" && !approval.decidedAutomatically);
  const decided = shown ? decidedSentence(approval, done) : null;
  if (!decided) return null;
  return (
    <p className="text-muted-foreground text-sm" data-decided>
      {decided}
    </p>
  );
}

/** A step waiting for approval: its note and the ways to decide it. */
function WaitingDecision({
  step,
  busy,
  onDecide,
  fixes,
  onFixes,
}: {
  step: RunStep;
  busy: boolean;
  onDecide: OnDecide;
  /** Words fixed at an approval that lets the reviewer fix them, until it is decided. */
  fixes: WordFix[];
  onFixes: (next: WordFix[]) => void;
}) {
  const disabled = busy || step.approval?.mayDecide === false;
  return (
    <>
      {step.approval && <ApprovalWaitingNote view={step.approval} />}
      {step.toolAsk ? (
        <AgentToolAskCard
          ask={step.toolAsk}
          disabled={disabled}
          onDecide={(approved, decision) => onDecide(step._id, approved, decision)}
        />
      ) : (
        <>
          {step.wordsToFix && (
            <WordFixes
              files={step.wordsToFix}
              fixes={fixes}
              disabled={disabled}
              onChange={onFixes}
            />
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={disabled}
              onClick={() =>
                onDecide(step._id, true, fixes.length > 0 ? { wordFixes: fixes } : undefined)
              }
            >
              <Check />
              {fixes.length > 0 ? "Approve with fixes" : "Approve"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => onDecide(step._id, false)}
            >
              <X />
              Reject
            </Button>
            <ReviewLink runStepId={step._id} />
          </div>
        </>
      )}
    </>
  );
}

/** What an Agent step did: its files to decide on, or its answer and what it went through. */
function AgentParts({
  node,
  step,
  busy,
  onDecide,
}: {
  node: AutomationNode;
  step: RunStep;
  busy: boolean;
  onDecide: OnDecide;
}) {
  if (step.files) {
    return (
      <AgentFiles
        files={step.files}
        toolsInput={node.input.tools}
        busy={busy}
        onDecide={onDecide}
        waitingNote={(view) => <ApprovalWaitingNote view={view} />}
      />
    );
  }
  if (node.kind !== "agent") return null;
  return (
    <>
      <AgentTestResult step={step} toolsInput={node.input.tools} />
      <AgentHistory step={step} toolsInput={node.input.tools} />
    </>
  );
}

/** The line under a step's title: what it waits for, or what it did. */
function rowSentence(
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
function StepAside({ step }: { step: RunStep }) {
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

/** One step of the run: what it did, and below it the detail it has. */
function StepRow({
  node,
  step,
  run,
  byNode,
  passed,
  marked,
  last,
  busy,
  onDecide,
  fixes,
  onFixes,
}: {
  node: AutomationNode;
  step: RunStep;
  run: RunDetails;
  byNode: Map<string, RunStep>;
  passed: Map<string, string[]>;
  marked: boolean;
  last: boolean;
  busy: boolean;
  onDecide: OnDecide;
  fixes: WordFix[];
  onFixes: (next: WordFix[]) => void;
}) {
  const look = nodeLook(node);
  const Icon = look.icon;
  const quiet = step.status === "skipped" || step.status === "pending";
  const child = run.startedRuns.find((started) => started.runId === step.childRunId);
  return (
    <Row
      stepId={node.id}
      quiet={quiet}
      marked={marked}
      last={last}
      icon={<Icon className={cn("size-4", look.tint)} aria-hidden="true" />}
      title={nodeTitle(node)}
      sentence={rowSentence(node, step, run, byNode)}
      got={quiet ? undefined : receivedBy(node.id, passed)}
      aside={<StepAside step={step} />}
    >
      <RetryNotes step={step} retryLimit={run.retryLimit} />
      {step.error && (
        <Alert variant="destructive">
          <AlertDescription>
            <FailureText text={step.error} />
          </AlertDescription>
        </Alert>
      )}
      {step.status === "waiting_approval" ? (
        <WaitingDecision
          step={step}
          busy={busy}
          onDecide={onDecide}
          fixes={fixes}
          onFixes={onFixes}
        />
      ) : (
        <DecidedNote step={step} />
      )}
      <AgentParts node={node} step={step} busy={busy} onDecide={onDecide} />
      {child && <StartedRunLink run={child} />}
      {/* A logic step reads its files only to decide; that is not news to anyone. */}
      {node.kind === "step" && <StepFacts facts={step.facts} />}
      <StepFiles label={`Files from ${nodeTitle(node)}`} files={filesMadeBy(node, step)} />
      {(step.jobs.length > 0 || step.retries > 0) && (
        <StepLog runStepId={step._id} title={nodeTitle(node)} />
      )}
    </Row>
  );
}

/**
 * What happened in a run, step by step in the canvas's order: one row per step with what
 * it did, how long it took, what it found out and the files it made.
 */
export function RunSteps({
  run,
  highlighted,
  busy,
  onDecide,
}: {
  run: RunDetails;
  /** The step chosen on the canvas, shown marked. */
  highlighted: string | null;
  busy: boolean;
  onDecide: OnDecide;
}) {
  const byNode = new Map(run.steps.map((step) => [step.nodeId, step]));
  // Words fixed at an approval that lets the reviewer fix them, by step, until it is decided.
  const [fixes, setFixes] = useState<Record<string, WordFix[]>>({});
  const fixesOf = (runStepId: string) => fixes[runStepId] ?? [];
  const rows = inCanvasOrder(run.nodes as AutomationNode[]).filter((node) => byNode.has(node.id));
  const TriggerIcon = RUN_TRIGGER_ICONS[run.triggerKind];
  const passed = passedAlong({
    trigger: run.trigger,
    edges: run.edges as { source: string; target: string; branch?: string }[],
    nodes: run.nodes,
    steps: run.steps,
  });

  return (
    <OutputNamesProvider names={run.outputNames} platforms={run.outputPlatforms}>
      <section aria-labelledby="run-steps-title" className="rounded-xl bg-surface">
        <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
          <h2 id="run-steps-title" className="text-sm font-semibold">
            What happened
          </h2>
          <p className="text-muted-foreground text-xs">
            {tally(run.steps)}
            {aiLine(run) && (
              <>
                {" · "}
                <span data-ai-spent="run" className="tabular-nums">
                  {aiLine(run)}
                </span>
              </>
            )}
          </p>
        </header>

        <ol className="py-2">
          <Row
            icon={<TriggerIcon className={cn("size-4", TRIGGER_TINT)} aria-hidden="true" />}
            title={run.testOf ? "Test of one step" : RUN_TRIGGER_LABELS[run.triggerKind]}
            sentence={
              run.startedWith ? (
                <>
                  Started with{" "}
                  <span className="text-foreground font-medium">{run.startedWith}</span>
                </>
              ) : (
                "Started this run."
              )
            }
            aside={<span className="tabular-nums">{until(run.startedAt)}</span>}
            last={rows.length === 0}
          />
          {rows.map((node, index) => (
            <StepRow
              key={node.id}
              node={node}
              step={byNode.get(node.id)!}
              run={run}
              byNode={byNode}
              passed={passed}
              marked={highlighted === node.id}
              last={index === rows.length - 1}
              busy={busy}
              onDecide={onDecide}
              fixes={fixesOf(byNode.get(node.id)!._id)}
              onFixes={(next) => setFixes((all) => ({ ...all, [byNode.get(node.id)!._id]: next }))}
            />
          ))}
        </ol>
      </section>
    </OutputNamesProvider>
  );
}

/**
 * What the run spent asking the AI, beside its limit when the team set one: "AI $0.12 of
 * $1.00". Nothing for a run that asked nothing and has no limit.
 */
export function aiLine(run: { aiSpent?: number; aiLimit?: number | null }): string | null {
  const spent = run.aiSpent ?? 0;
  const limit = run.aiLimit ?? null;
  if (spent === 0 && limit === null) return null;
  return limit === null
    ? `AI ${dollarsText(spent)}`
    : `AI ${dollarsText(spent)} of ${dollarsText(limit)}`;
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
function Row({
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
