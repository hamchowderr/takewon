"use client";

import { AGENT_MODELS, agentToolsOf, dollarsText, getNodeType } from "@takewon/automation-core";
import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatDuration } from "@/lib/catalog";
import { cn } from "@/lib/utils";

import { useFileName } from "@/components/jobs/media-preview";

type Asked = {
  kind: "asked";
  at: number;
  ms: number;
  outcome: "answered" | "paused" | "failed";
  rounds?: number;
  model?: string;
  spent: number;
  error?: string;
};
type ToolUse = {
  kind: "tool";
  tool: string;
  at: number;
  ms: number;
  outcome: "done" | "test" | "failed";
  decided?: "approved" | "declined";
  error?: string;
  jobs: { _id: string; status: string; outputs: string[] }[];
};
export type AgentLogView = (Asked | ToolUse)[];

export type AgentHistoryStep = {
  agentLog: AgentLogView | null;
  agentRan: {
    teamVersion: number | null;
    automationVersion: number | null;
    model?: string;
  } | null;
  agentTraceId: string | null;
};

/** A model's name as people know it: "Claude Haiku 5.5". */
export function modelName(id: string): string {
  return AGENT_MODELS.find((one) => one.id === id)?.name ?? id.replace(/^[^/]+\//, "");
}

/**
 * The step's history in one line: "2 calls, 3 rounds · Thinking 6s · Tools 41s · AI $0.02".
 * Null when it has none.
 */
export function agentSummary(log: AgentLogView | null): string | null {
  if (!log?.length) return null;
  const calls = log.filter((entry): entry is Asked => entry.kind === "asked");
  const tools = log.filter((entry): entry is ToolUse => entry.kind === "tool");
  const rounds = calls.reduce((sum, call) => sum + (call.rounds ?? 0), 0);
  const parts = [
    `${calls.length} call${calls.length === 1 ? "" : "s"} to the agent${
      rounds ? `, ${rounds} round${rounds === 1 ? "" : "s"}` : ""
    }`,
    `Thinking ${formatDuration(calls.reduce((sum, call) => sum + call.ms, 0))}`,
  ];
  if (tools.length) {
    parts.push(`Tools ${formatDuration(tools.reduce((sum, tool) => sum + tool.ms, 0))}`);
  }
  const spent = calls.reduce((sum, call) => sum + call.spent, 0);
  if (spent > 0) parts.push(`AI ${dollarsText(spent)}`);
  return parts.join(" · ");
}

/** One call to the agent, as a sentence. */
export function askedSentence(call: Asked, toolName?: string): string {
  const rounds = call.rounds ? ` after ${call.rounds} round${call.rounds === 1 ? "" : "s"}` : "";
  const took = `, ${formatDuration(call.ms)}`;
  if (call.outcome === "answered") return `The agent answered${rounds}${took}.`;
  if (call.outcome === "paused") {
    return `The agent asked to use ${toolName ?? "a tool"}${rounds}${took}.`;
  }
  return `No answer from the agent${took}.${call.error ? ` ${call.error}` : ""}`;
}

/** One tool use, as a sentence. */
export function toolSentence(use: ToolUse, title: string): string {
  const took = formatDuration(use.ms);
  if (use.outcome === "test") return `${title} did not run, because this is a test.`;
  if (use.outcome === "done") {
    return use.decided === "approved"
      ? `Someone approved ${title}, and it ran in ${took}.`
      : `${title} ran in ${took}.`;
  }
  if (use.decided === "declined") return `Someone said no to ${title}.`;
  return `${title} did not work: ${use.error ?? "no reason given"}`;
}

/**
 * What an Agent step did in a run: a one-line summary, then each call to the agent and
 * each tool it used (with the files the tool made), the versions it ran with, and the trace
 * id that finds it in the logs.
 */
export function AgentHistory({
  step,
  toolsInput,
}: {
  step: AgentHistoryStep;
  /** The step's tools setting, to name each tool by its step. */
  toolsInput: unknown;
}) {
  const [open, setOpen] = useState(false);
  const nameOf = useFileName();
  const summary = agentSummary(step.agentLog);
  if (!summary) return null;
  const titleOf = (name: string) => {
    const tool = agentToolsOf(toolsInput).find((one) => one.name === name);
    return (tool && getNodeType(tool.type)?.title) ?? name;
  };
  const log = step.agentLog ?? [];
  const ran = step.agentRan;
  const versions = [
    ran?.teamVersion != null ? `Team agent version ${ran.teamVersion}` : null,
    ran?.automationVersion != null ? `Automation version ${ran.automationVersion}` : null,
    ran?.model ? modelName(ran.model) : null,
  ].filter((part): part is string => part !== null);

  return (
    <section
      aria-label="What the agent did"
      className="flex flex-col gap-1.5"
      data-agent-history=""
    >
      <p className="text-muted-foreground text-sm">{summary}</p>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-xs">
          <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />
          {open ? "Hide what the agent did" : "Show what the agent did"}
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2 flex flex-col gap-2">
          <ol aria-label="Each thing the agent did" className="flex flex-col gap-1.5 text-sm">
            {log.map((entry, index) => {
              const next = log[index + 1];
              return (
                <li
                  key={`${entry.kind}-${entry.at}`}
                  data-agent-entry={
                    entry.kind === "asked" ? entry.outcome : `tool-${entry.outcome}`
                  }
                  className="flex flex-col gap-0.5"
                >
                  <span>
                    {entry.kind === "asked"
                      ? askedSentence(entry, next?.kind === "tool" ? titleOf(next.tool) : undefined)
                      : toolSentence(entry, titleOf(entry.tool))}
                  </span>
                  {entry.kind === "tool" && entry.jobs.flatMap((job) => job.outputs).length > 0 && (
                    <span className="text-muted-foreground min-w-0 truncate text-xs">
                      Made{" "}
                      {entry.jobs
                        .flatMap((job) => job.outputs)
                        .map((url, at) => (
                          <span key={url}>
                            {at > 0 && ", "}
                            <a href={url} className="underline underline-offset-2">
                              {nameOf(url)}
                            </a>
                          </span>
                        ))}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          {versions.length > 0 && (
            <p className="text-muted-foreground text-xs">Ran with {versions.join(" · ")}</p>
          )}
          {step.agentTraceId && (
            <p className="text-muted-foreground text-xs">
              Trace <span className="font-mono break-all">{step.agentTraceId}</span>, to find it in
              the logs
            </p>
          )}
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
