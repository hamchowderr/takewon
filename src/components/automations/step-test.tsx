"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { AutomationNode } from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import { ArrowRight, History, Play } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { FailureText } from "@/components/failure-text";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatDuration } from "@/lib/catalog";

import { AgentTestResult } from "./agent-test-result";
import { PastRunPicker } from "./past-run-picker";
import { RunDialog } from "./run-dialog";
import { RunStatusBadge, shownStatus } from "./run-status";
import { StepFacts, StepFiles } from "./step-files";

/**
 * Tries one step on its own, on a file of the person's choosing, with its settings as
 * they are in the editor right now. The result shows under the button and updates live.
 */
export function StepTest({
  automationId,
  node,
  runId,
  onStarted,
}: {
  automationId: Id<"automations">;
  node: Omit<AutomationNode, "position">;
  /** The last test of this step, if there was one since the editor opened. */
  runId: Id<"runs"> | undefined;
  onStarted: (runId: Id<"runs">) => void;
}) {
  const testStep = useMutation(api.automations.automationTries.testStep);
  const testFromRun = useMutation(api.automations.automationTries.testStepFromRun);
  const [choosing, setChoosing] = useState(false);
  const [pickingRun, setPickingRun] = useState(false);
  const run = useQuery(api.automations.runs.get, runId ? { runId } : "skip");
  // Past runs that got as far as this step, to test it with what they made before it.
  const pastRuns =
    useQuery(api.automations.runs.reachedStep, { automationId, nodeId: node.id }) ?? [];
  const step = run?.steps.find((one) => one.nodeId === run.testNode) ?? run?.steps[0];
  const going = step !== undefined && (step.status === "running" || step.status === "pending");
  const agent = node.kind === "agent";

  return (
    <section aria-label="Test this step" className="flex flex-col gap-3 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid min-w-56 flex-1">
          <h3 className="text-sm font-medium">Test this step</h3>
          <p className="text-muted-foreground text-xs">
            {pastRuns.length > 0
              ? "Runs just this step, on one file or with what a past run made before it. Nothing after it runs."
              : "Runs just this step on one file. Nothing after it runs."}
            {agent && " Nothing is sent out of takewon and nobody is asked."}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {pastRuns.length > 0 && (
            <Button size="sm" variant="ghost" disabled={going} onClick={() => setPickingRun(true)}>
              <History />
              Use a Past Run
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={going} onClick={() => setChoosing(true)}>
            <Play />
            {run ? "Test again" : "Test"}
          </Button>
        </div>
      </div>

      {run && step && (
        <div className="flex flex-col gap-3" aria-live="polite" data-step-test={step.status}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <RunStatusBadge status={shownStatus(step)} />
            <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
              {run.startedWith ? `On ${run.startedWith}` : "With no file"}
              {run.testFrom ? ", with what a past run made before it" : ""}
              {step.startedAt && step.finishedAt && step.finishedAt - step.startedAt >= 1000
                ? `, took ${formatDuration(step.finishedAt - step.startedAt)}`
                : ""}
            </span>
          </div>
          {going && (
            <p className="text-muted-foreground text-sm">
              {step.retryAt
                ? "The first try failed. Trying again."
                : "Working on it. This updates by itself."}
            </p>
          )}
          {step.error && (
            <Alert variant="destructive">
              <AlertDescription>
                <FailureText text={step.error} />
              </AlertDescription>
            </Alert>
          )}
          <StepFacts facts={step.facts} />
          {agent && <AgentTestResult step={step} toolsInput={node.input.tools} />}
          <StepFiles label="Files from the test" files={step.outputs} className="sm:grid-cols-2" />
          {step.status === "done" &&
            step.outputs.length === 0 &&
            step.facts.length === 0 &&
            !step.answer && (
              <p className="text-muted-foreground text-sm">Finished, with nothing to show.</p>
            )}
          <Link
            href={`/automations/${automationId}/runs/${run._id}`}
            className="text-muted-foreground hover:text-foreground flex items-center gap-1 self-start text-xs underline-offset-4 hover:underline"
          >
            Open the test run
            <ArrowRight className="size-3" aria-hidden="true" />
          </Link>
        </div>
      )}

      <PastRunPicker
        open={pickingRun}
        onOpenChange={setPickingRun}
        runs={pastRuns}
        start={async (pastRunId) => {
          const started = await testFromRun({
            automationId,
            node: { ...node, position: { x: 0, y: 0 } },
            runId: pastRunId,
          });
          onStarted(started);
          setPickingRun(false);
        }}
      />

      <RunDialog
        open={choosing}
        onOpenChange={setChoosing}
        startsOnUpload={false}
        onUploadedOnly={() => setChoosing(false)}
        title="Test this step on one file"
        description="Only this step runs, with its settings as they are now, even if they are not saved yet."
        withoutFile={false}
        start={async (fileUrl) => {
          const started = await testStep({
            automationId,
            node: { ...node, position: { x: 0, y: 0 } },
            fileUrl,
          });
          onStarted(started);
          setChoosing(false);
        }}
      />
    </section>
  );
}
