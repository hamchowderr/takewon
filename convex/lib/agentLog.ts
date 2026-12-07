import type { Doc, Id } from "../_generated/dataModel";

/** The most entries an Agent step's history keeps; older ones drop off. */
export const MAX_AGENT_LOG = 60;

export type AgentLogEntry = NonNullable<Doc<"runSteps">["agentLog"]>[number];

/**
 * The step's history with `entry` added in time order, keeping the newest MAX_AGENT_LOG. A
 * call to the agent is kept once it ends, which can be after the tool it asked for has
 * already been answered (a test, or a tool used up), so entries go in by when they began.
 */
export function withEntry(step: Doc<"runSteps">, entry: AgentLogEntry): AgentLogEntry[] {
  return [...(step.agentLog ?? []), entry]
    .sort((one, other) => one.at - other.at)
    .slice(-MAX_AGENT_LOG);
}

/**
 * A tool use as it ends, from what goes back to the agent: the job's files and result, a
 * test's note, or why it did not run.
 */
export function toolEntry(
  step: Doc<"runSteps">,
  pause: NonNullable<Doc<"runSteps">["agentPause"]>,
  result: unknown,
  jobIds: Id<"jobs">[],
  now: number,
): AgentLogEntry {
  const told = (result ?? {}) as { error?: unknown; test?: unknown };
  const outcome =
    typeof told.error === "string" ? "failed" : typeof told.test === "string" ? "test" : "done";
  return {
    kind: "tool",
    tool: pause.tool,
    at: pause.since,
    ms: Math.max(0, now - pause.since),
    outcome,
    ...(step.toolDecided ? { decided: step.toolDecided } : {}),
    jobIds,
    ...(outcome === "failed" ? { error: String(told.error).slice(0, 500) } : {}),
  };
}
