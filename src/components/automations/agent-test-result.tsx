"use client";

import { agentToolsOf, dollarsText, getNodeType } from "@takewon/automation-core";

import { StepFacts } from "./run-steps";

type AgentTestStep = {
  answer?: unknown;
  toolUses?: Record<string, number> | null;
  wouldSend?: { tool: string; input: unknown }[] | null;
  aiSpent?: number | null;
};

/** A value from the agent's answer as plain words, not code. */
export function answerText(value: unknown): string {
  if (value === null || value === undefined) return "Nothing";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(answerText).join(", ");
  return Object.entries(value as Record<string, unknown>)
    .map(([key, one]) => `${key}: ${answerText(one)}`)
    .join("; ");
}

/**
 * What an Agent step did in a test: its answer, the tools it used, what it would have sent
 * out of takewon (a test sends nothing), and what it spent.
 */
export function AgentTestResult({
  step,
  toolsInput,
}: {
  step: AgentTestStep;
  /** The step's tools setting, to name each tool by its step. */
  toolsInput: unknown;
}) {
  const titleOf = (name: string) => {
    const tool = agentToolsOf(toolsInput).find((one) => one.name === name);
    return (tool && getNodeType(tool.type)?.title) ?? name;
  };
  const answer =
    step.answer && typeof step.answer === "object"
      ? Object.entries(step.answer as Record<string, unknown>).map(([label, value]) => ({
          label,
          value: answerText(value),
        }))
      : [];
  const used = Object.entries(step.toolUses ?? {}).filter(([, times]) => times > 0);
  const sent = step.wouldSend ?? [];

  return (
    <div className="flex flex-col gap-3" data-agent-test="">
      {answer.length > 0 && (
        <section aria-label="The agent's answer" className="flex flex-col gap-1.5">
          <h4 className="text-muted-foreground text-xs font-medium">Answer</h4>
          <StepFacts facts={answer} />
        </section>
      )}
      {used.length > 0 && (
        <section aria-label="Tools the agent used" className="flex flex-col gap-1.5">
          <h4 className="text-muted-foreground text-xs font-medium">Tools Used</h4>
          <ul className="text-sm">
            {used.map(([name, times]) => (
              <li key={name}>
                {titleOf(name)}, {times} time{times === 1 ? "" : "s"}
              </li>
            ))}
          </ul>
        </section>
      )}
      {sent.length > 0 && (
        <section aria-label="Not sent in a test" className="flex flex-col gap-1.5">
          <h4 className="text-muted-foreground text-xs font-medium">
            Not Sent, Because This Is a Test
          </h4>
          {sent.map((call, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: calls are kept in order and never move.
            <div key={index} className="flex flex-col gap-1">
              <p className="text-sm">{titleOf(call.tool)} would have run with:</p>
              <StepFacts
                facts={Object.entries((call.input ?? {}) as Record<string, unknown>).map(
                  ([label, value]) => ({ label, value: answerText(value) }),
                )}
              />
            </div>
          ))}
        </section>
      )}
      {step.aiSpent ? (
        <p className="text-muted-foreground text-xs">AI {dollarsText(step.aiSpent)}</p>
      ) : null}
    </div>
  );
}
