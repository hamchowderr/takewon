import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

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

/**
 * What an Agent step did, for the run page: each call to the agent and each tool it used,
 * with the files each tool's jobs made; the versions it ran with; and its trace id.
 */
export async function agentHistoryOf(ctx: QueryCtx, step: Doc<"runSteps">) {
  const log = step.agentLog ?? [];
  const made = new Map<string, { status: Doc<"jobs">["status"]; outputs: string[] }>();
  for (const entry of log) {
    if (entry.kind !== "tool") continue;
    for (const jobId of entry.jobIds) {
      const job = await ctx.db.get(jobId);
      if (job) made.set(jobId, { status: job.status, outputs: job.outputs });
    }
  }
  return {
    agentLog: log.length
      ? log.map((entry) =>
          entry.kind === "tool"
            ? {
                ...entry,
                jobs: entry.jobIds.flatMap((jobId) => {
                  const job = made.get(jobId);
                  return job ? [{ _id: jobId, ...job }] : [];
                }),
              }
            : entry,
        )
      : null,
    agentRan: step.agentRan ?? null,
    agentTraceId: step.agentTraceId ?? null,
  };
}
