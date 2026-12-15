"use client";

import { Check, ChevronRight, CircleAlert, LoaderCircle, type LucideIcon } from "lucide-react";
import { type ComponentProps, useState } from "react";

import {
  ChainOfThought,
  ChainOfThoughtContent,
  ChainOfThoughtStep,
} from "@/components/ai-elements/chain-of-thought";
import { Shimmer } from "@/components/ai-elements/shimmer";
import type {
  AgentControllerContentPart,
  AgentControllerMessage,
} from "@/lib/agent-controller/events";
import { cn } from "@/lib/utils";

/** A tool call as the transcript carries it. */
export type StepCall = { id: string; name: string; args: unknown };
/** A tool call's result, paired by id. */
export type StepResult = { result?: unknown; isError?: boolean };

/** One thing the agent did, in the host's own words. */
export type StepLine = {
  /** "Reading the automation". */
  title: string;
  /** Short facts under it once it is done ("Nothing is stopping it from running."). */
  facts?: string[];
};

/** Tools that have their own surface (plan card, question, goal), never a step. */
const OWN_SURFACE = new Set(["submit_plan", "ask_user", "setGoal"]);

export type TranscriptBlock =
  | { kind: "user"; key: string; message: AgentControllerMessage }
  | { kind: "parts"; key: string; parts: { key: string; part: AgentControllerContentPart }[] }
  | { kind: "steps"; key: string; calls: StepCall[] };

/**
 * The conversation as blocks to draw: each person's message, the agent's words and
 * pictures, and every run of tool calls between them as one group of steps. A turn that
 * reads, checks and tries five things reads as one line, not five boxes. Results ride with
 * their calls (paired by id), and empty text between two calls does not split a group.
 */
export function transcriptBlocks(
  messages: AgentControllerMessage[],
  partKey: (messageId: string, index: number) => string,
): TranscriptBlock[] {
  const blocks: TranscriptBlock[] = [];
  const last = () => blocks.at(-1);
  for (const m of messages) {
    if (m.role === "user") {
      blocks.push({ kind: "user", key: m.id, message: m });
      continue;
    }
    if (m.role !== "assistant") continue;
    m.content.forEach((part, i) => {
      if (part.type === "tool_result") return;
      if (part.type === "text" && !String((part as { text?: unknown }).text ?? "").trim()) return;
      const key = partKey(m.id, i);
      if (part.type === "tool_call" && !OWN_SURFACE.has(String(part.name))) {
        const call = part as StepCall;
        const open = last();
        if (open?.kind === "steps") open.calls.push(call);
        else blocks.push({ kind: "steps", key, calls: [call] });
        return;
      }
      const open = last();
      if (open?.kind === "parts") open.parts.push({ key, part });
      else blocks.push({ kind: "parts", key, parts: [{ key, part }] });
    });
  }
  return blocks;
}

type Row = {
  key: string;
  line: StepLine;
  times: number;
  state: "done" | "failed" | "running";
  error?: string;
};

/** Calls as rows. The same step done again and again in a row shows once, with a count. */
export function stepRows(
  calls: StepCall[],
  results: Map<string, StepResult>,
  describe: (call: StepCall, result: StepResult | undefined) => StepLine,
): Row[] {
  const rows: Row[] = [];
  for (const call of calls) {
    const result = results.get(call.id);
    const line = describe(call, result);
    const state = !result ? "running" : result.isError ? "failed" : "done";
    const error = state === "failed" ? errorText(result?.result) : undefined;
    const prev = rows.at(-1);
    if (prev && prev.line.title === line.title && prev.state === "done" && state === "done") {
      prev.times += 1;
      prev.line = line;
      continue;
    }
    rows.push({ key: call.id, line, times: 1, state, error });
  }
  return rows;
}

function errorText(result: unknown): string {
  return typeof result === "string" && result.trim() ? result : "That did not work.";
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

const Spin = ((props: ComponentProps<typeof LoaderCircle>) => (
  <LoaderCircle {...props} className={cn(props.className, "animate-spin")} />
)) as unknown as LucideIcon;
const Failed = ((props: ComponentProps<typeof CircleAlert>) => (
  <CircleAlert {...props} className={cn(props.className, "text-destructive")} />
)) as unknown as LucideIcon;

/**
 * A run of things the agent did, as one AI Elements Chain of Thought. While it works the
 * list is open and the step under way is named in the line at the top; once done it folds
 * to "Worked through 6 steps", which opens again on a click (as v0 and Linear show an
 * agent's work). Plain rows with a mark, no box around each one.
 */
export function TurnSteps({
  calls,
  results,
  describe,
  live,
}: {
  calls: StepCall[];
  results: Map<string, StepResult>;
  describe: (call: StepCall, result: StepResult | undefined) => StepLine;
  /** This is the turn the agent is working on now. */
  live: boolean;
}) {
  const rows = stepRows(calls, results, describe);
  const running = live && rows.some((r) => r.state === "running");
  const [chosen, setChosen] = useState<boolean | undefined>(undefined);
  const open = chosen ?? running;
  const failed = rows.filter((r) => r.state === "failed").length;
  const current = rows.findLast((r) => r.state === "running");
  const summary =
    `Worked through ${plural(calls.length, "step", "steps")}` +
    (failed ? `, ${failed} did not work` : "");

  return (
    <ChainOfThought open={open} onOpenChange={setChosen} className="space-y-3" data-steps>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setChosen(!open)}
        className="text-muted-foreground hover:text-foreground flex w-full items-center gap-1.5 text-left text-sm transition-colors"
      >
        <ChevronRight
          aria-hidden="true"
          className={cn("size-4 shrink-0 transition-transform", open && "rotate-90")}
        />
        {running && current ? (
          <Shimmer className="text-sm">{`${current.line.title}…`}</Shimmer>
        ) : (
          <span>{summary}</span>
        )}
      </button>
      <ChainOfThoughtContent className="mt-0 space-y-3 pl-0.5">
        {rows.map((row) => (
          <ChainOfThoughtStep
            key={row.key}
            icon={
              row.state === "running"
                ? live
                  ? Spin
                  : Check
                : row.state === "failed"
                  ? Failed
                  : Check
            }
            status={row.state === "running" && live ? "active" : "complete"}
            label={
              <span className="text-foreground">
                {row.line.title}
                {row.times > 1 && (
                  <span className="text-muted-foreground">{` · ${row.times} times`}</span>
                )}
              </span>
            }
            description={
              row.error ? (
                <span>{row.error}</span>
              ) : row.line.facts?.length ? (
                <ul className="space-y-0.5">
                  {row.line.facts.map((fact) => (
                    <li key={fact}>{fact}</li>
                  ))}
                </ul>
              ) : undefined
            }
          />
        ))}
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}
