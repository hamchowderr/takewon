"use client";

import { type AutomationNode } from "@takewon/automation-core";
import { Check, X } from "lucide-react";
import { useState } from "react";

import { OutputNamesProvider } from "@/components/jobs/media-preview";

import { FailureText } from "@/components/failure-text";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import { nodeTitle, RUN_TRIGGER_LABELS } from "@/lib/automations";
import { cn } from "@/lib/utils";

import { AgentFiles } from "./agent-files";
import { AgentHistory } from "./agent-history";
import { AgentTestResult } from "./agent-test-result";
import { AgentToolAskCard } from "./agent-tool-ask";
import { ApprovalWaitingNote, decidedSentence } from "./approval-status.paid";
import { type WordFix, WordFixes } from "./word-fixes";
import { HandedOnFiles, StepFacts, StepFiles } from "./step-files";
import { StepLog } from "./step-log";
import { until } from "./step-sentence";
import { nodeLook } from "./node-look";
import { RUN_TRIGGER_ICONS } from "./node-look";
import { TRIGGER_TINT } from "./node-look";

import {
  filesMadeBy,
  ReviewLink,
  RetryNotes,
  Row,
  rowSentence,
  StartedRunLink,
  StepAside,
} from "./run-step-row";
import {
  aiLine,
  inCanvasOrder,
  type OnDecide,
  passedAlong,
  receivedBy,
  type RunDetails,
  type RunStep,
  tally,
} from "./run-steps-data";

export { aiLine, passedAlong, type RunDetails, waitingForOf } from "./run-steps-data";
export { StartedRunLink } from "./run-step-row";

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

/** One step of the run: what it did, and below it the detail it has. */
/** A step's files: folded when they are handed on to a later step, shown when they are not. */
function FilesFrom({
  node,
  step,
  passed,
}: {
  node: AutomationNode;
  step: RunStep;
  passed: Map<string, string[]>;
}) {
  const label = `Files from ${nodeTitle(node)}`;
  const files = filesMadeBy(node, step);
  const handedOn = [...passed.keys()].some((line) => line.startsWith(`${node.id}>`));
  // In-between files, on their way to the finished ones further down.
  if (handedOn) return <HandedOnFiles label={label} files={files} />;
  return <StepFiles label={label} files={files} />;
}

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
      <FilesFrom node={node} step={step} passed={passed} />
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
