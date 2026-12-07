"use client";

import type { Id } from "@convex/_generated/dataModel";
import type { ReactNode } from "react";

import { FailureText } from "@/components/failure-text";

import { AgentHistory } from "./agent-history";
import { AgentTestResult } from "./agent-test-result";
import { AgentToolAskCard, type ToolDecision } from "./agent-tool-ask";
import type { RunDetails } from "./run-steps";
import { RunStatusBadge, shownStatus } from "./run-status";

export type AgentFile = NonNullable<RunDetails["steps"][number]["files"]>[number];

/** How far an Agent step set to once per file has got, as one line under its name. */
export function agentFilesSentence(files: AgentFile[], status: string): string {
  const asking = files.filter((file) => file.status === "waiting_approval").length;
  if (asking > 0) {
    return `Waiting for someone to approve a tool the agent wants to use, for ${asking} ${asking === 1 ? "file" : "files"}.`;
  }
  const answered = files.filter((file) => file.status === "done").length;
  const of = `${answered} of ${files.length} ${files.length === 1 ? "file" : "files"}`;
  if (status === "running") return `Answered for ${of} so far.`;
  if (status === "failed") return "No file got an answer.";
  return `Answered for ${of}.`;
}

/**
 * Each file an Agent step set to once per file worked on: how it went, what the agent
 * answered for it, and a tool waiting for someone to approve it.
 */
export function AgentFiles({
  files,
  toolsInput,
  busy,
  onDecide,
  waitingNote,
}: {
  files: AgentFile[];
  /** The step's tools setting, to name each tool by its step. */
  toolsInput: unknown;
  busy: boolean;
  onDecide: (runStepId: Id<"runSteps">, approved: boolean, decision?: ToolDecision) => void;
  /** Who a file waiting on a person is with (run-steps passes the approval note in). */
  waitingNote: (approval: NonNullable<AgentFile["approval"]>) => ReactNode;
}) {
  if (files.length === 0) return null;
  return (
    <section aria-label="Each file" className="flex flex-col gap-1.5">
      <h4 className="text-muted-foreground text-xs font-medium">Each File</h4>
      <ul className="flex flex-col gap-2">
        {files.map((file) => (
          <li
            key={file._id}
            data-agent-file={file.status}
            className="bg-muted/40 flex min-w-0 flex-col gap-2 rounded-lg p-3"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="min-w-0 flex-1 truncate text-sm font-medium" title={file.file}>
                {file.file}
              </span>
              <RunStatusBadge status={shownStatus(file)} />
            </div>
            {file.status === "pending" && (
              <p className="text-muted-foreground text-sm">Waiting its turn.</p>
            )}
            {file.retryAt && file.status === "running" && (
              <p className="text-muted-foreground text-sm">The last try failed. Trying again.</p>
            )}
            {file.error && <FailureText className="text-destructive text-sm" text={file.error} />}
            {file.status === "waiting_approval" && file.approval && waitingNote(file.approval)}
            {file.status === "waiting_approval" && file.toolAsk && (
              <AgentToolAskCard
                ask={file.toolAsk}
                disabled={busy || file.approval?.mayDecide === false}
                onDecide={(approved, decision) => onDecide(file._id, approved, decision)}
              />
            )}
            <AgentTestResult step={file} toolsInput={toolsInput} />
            <AgentHistory step={file} toolsInput={toolsInput} />
          </li>
        ))}
      </ul>
    </section>
  );
}
