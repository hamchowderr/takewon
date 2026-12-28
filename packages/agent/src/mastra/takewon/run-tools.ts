import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { dashFor, dash, plainError } from "./convex";
import { automationId, need, userOf } from "./tool-context";
import { workingAutomationOf } from "./session-store";

export const listUploads = createTool({
  id: "list_uploads",
  description:
    "The team's uploaded files, newest first: name, kind of file and length. Use it to offer the person their files as ask_user options when they need to pick which to use, and to find the file to try an automation on.",
  inputSchema: z.object({}),
  outputSchema: z.object({
    uploads: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        kind: z.string(),
        seconds: z.number().nullable(),
      }),
    ),
  }),
  execute: async (_input, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    if (!session.organizationId) return { uploads: [] };
    try {
      const rows = (await client.query(dash.library.storage.listUploads, {
        organizationId: session.organizationId,
      })) as {
        _id: string;
        fileName: string;
        contentType: string;
        status: string;
        purpose: string | null;
        details: { duration?: number } | null;
      }[];
      return {
        uploads: rows
          // Brand files (a logo, music) are for steps to use, never to start a run.
          .filter((row) => row.status === "ready" && !row.purpose)
          .slice(0, 20)
          .map((row) => ({
            id: row._id,
            name: row.fileName,
            kind: row.contentType.split("/")[0] ?? "file",
            seconds: row.details?.duration ?? null,
          })),
      };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

export const tryAutomation = createTool({
  id: "try_automation",
  description:
    "Try an automation on one of the team's uploads, the way that upload would start it, whether or not it is switched on. It runs the real steps on the team's toolkit, so it takes time and uses their server. Leave uploadId out to use the newest upload the automation would take. Then call check_run with the runId to see how it went. Try an automation before offering to switch it on.",
  inputSchema: z.object({
    automationId,
    uploadId: z.string().optional().describe("An upload id from list_uploads."),
  }),
  outputSchema: z.object({ runId: z.string(), fileName: z.string(), address: z.string() }),
  execute: async (input, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    const id = need(input.automationId, workingAutomationOf(session));
    try {
      const { runId, fileName } = (await client.action(dash.automations.automations.tryOnUpload, {
        automationId: id,
        ...(input.uploadId ? { uploadId: input.uploadId } : {}),
      })) as { runId: string; fileName: string };
      return { runId, fileName, address: `/automations/${id}/runs/${runId}` };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

type RunStep = {
  nodeId: string;
  status: string;
  error: string | null;
  outputs: string[];
  retries: number;
  // For an approval step (and an Agent step waiting on a person): who is asked and who
  // decided. See approvalView in convex/lib/approvals.paid.ts.
  approval?: {
    asked: string[];
    decidedBy: string | null;
    decidedAutomatically: boolean;
  } | null;
};
type RunView = {
  _id: string;
  automationId: string;
  status: string;
  error: string | null;
  nodes: { id: string; kind: string; stepId?: string; label?: string }[];
  steps: RunStep[];
};

/** A file's name from its link, without the signing that follows "?". */
function fileNameOf(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.split("/").pop() || url);
  } catch {
    return url;
  }
}

/** A run as the model reads it: each step in canvas order, what it made, what went wrong. */
export function runReport(run: RunView) {
  const byNode = new Map(run.steps.map((step) => [step.nodeId, step]));
  return {
    runId: run._id,
    status: run.status,
    finished: !["running", "waiting"].includes(run.status),
    error: run.error,
    address: `/automations/${run.automationId}/runs/${run._id}`,
    steps: run.nodes.map((node) => {
      const step = byNode.get(node.id);
      return {
        id: node.id,
        // The step's type, as list_step_types names it; the panel shows its title.
        type: node.kind === "step" ? `step:${node.stepId ?? ""}` : node.kind,
        name: node.label ?? null,
        status: step?.status ?? "pending",
        error: step?.error ?? null,
        made: (step?.outputs ?? []).slice(0, 10).map(fileNameOf),
        madeCount: step?.outputs.length ?? 0,
        triedAgain: step?.retries ?? 0,
        ...(step?.approval ? { approval: approvalReport(step) } : {}),
      };
    }),
  };
}

/**
 * A step that waits on a person, in words the agent cannot misread: whether it is still
 * waiting and on whom, or who let it carry on. Without this a finished approval step
 * looked like any other finished step, and the agent said it had passed straight through.
 */
function approvalReport(step: RunStep) {
  const approval = step.approval!;
  if (step.status === "waiting_approval") {
    return {
      decided: "not yet" as const,
      waitingFor: approval.asked.length ? approval.asked : ["anyone on the team"],
    };
  }
  const by = approval.decidedAutomatically
    ? "nobody, so it decided by itself when the time was up"
    : (approval.decidedBy ?? "someone on the team");
  return { decided: step.status === "done" ? ("approved" as const) : ("sent back" as const), by };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const checkRun = createTool({
  id: "check_run",
  description:
    'How a run is going: its status ("running", "waiting" for a person or a timer, "done", "failed", "cancelled") and each step with what it made and any error. Waits up to waitSeconds for the run to finish or stop at an approval before answering.',
  inputSchema: z.object({
    runId: z.string(),
    waitSeconds: z.number().int().min(0).max(120).default(60),
  }),
  outputSchema: z.object({
    runId: z.string(),
    status: z.string(),
    finished: z.boolean(),
    error: z.string().nullable(),
    address: z.string(),
    steps: z.array(
      z.object({
        id: z.string(),
        type: z.string(),
        name: z.string().nullable(),
        status: z.string(),
        error: z.string().nullable(),
        made: z.array(z.string()),
        madeCount: z.number(),
        triedAgain: z.number(),
        approval: z
          .object({
            decided: z.enum(["not yet", "approved", "sent back"]),
            waitingFor: z.array(z.string()).optional(),
            by: z.string().optional(),
          })
          .optional()
          .describe(
            "Only on a step that waits for a person to approve. The run stopped there until they decided.",
          ),
      }),
    ),
  }),
  execute: async ({ runId, waitSeconds }, ctx) => {
    const { client } = dashFor(userOf(ctx));
    const until = Date.now() + (waitSeconds ?? 60) * 1000;
    try {
      for (;;) {
        const run = (await client.query(dash.automations.runs.get, { runId })) as RunView | null;
        if (!run) throw new Error("There is no such run for this team.");
        // "waiting" means a person or a timer has to act, so there is no point waiting.
        if (run.status !== "running" || Date.now() >= until) return runReport(run);
        await sleep(3000);
      }
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});

type TeamRunRow = {
  _id: string;
  automationId: string;
  automationName: string;
  status: string;
  startedAt: number;
  finishedAt?: number | null;
  error?: string | null;
  startedWith?: string | null;
};

export const listRuns = createTool({
  id: "list_runs",
  description:
    "The team's latest runs, newest first: which automation, its status, the file it started with and when. Name an automation to see only its runs. Use it to find a run's id for check_run when the person names a run by its automation or its file.",
  inputSchema: z.object({
    automation: z.string().optional().describe("Only runs of the automation with this name or id."),
    status: z.enum(["all", "failed"]).default("all"),
    limit: z.number().int().min(1).max(50).default(10),
  }),
  outputSchema: z.object({
    runs: z.array(
      z.object({
        runId: z.string(),
        automationId: z.string(),
        automation: z.string(),
        status: z.string(),
        startedWith: z.string().nullable(),
        startedAt: z.string(),
        finishedAt: z.string().nullable(),
        error: z.string().nullable(),
        address: z.string(),
      }),
    ),
  }),
  execute: async ({ automation, status, limit }, ctx) => {
    const { client, session } = dashFor(userOf(ctx));
    if (!session.organizationId) return { runs: [] };
    try {
      const listed = (await client.query(dash.automations.runs.listForTeam, {
        organizationId: session.organizationId,
        status: status ?? "all",
      })) as { runs: TeamRunRow[] };
      const wanted = automation?.trim().toLowerCase();
      const runs = listed.runs
        .filter(
          (run) =>
            !wanted ||
            run.automationId === automation?.trim() ||
            run.automationName.toLowerCase() === wanted,
        )
        .slice(0, limit ?? 10)
        .map((run) => ({
          runId: run._id,
          automationId: run.automationId,
          automation: run.automationName,
          status: run.status,
          startedWith: run.startedWith ?? null,
          startedAt: new Date(run.startedAt).toISOString(),
          finishedAt: run.finishedAt ? new Date(run.finishedAt).toISOString() : null,
          error: run.error ?? null,
          address: `/automations/${run.automationId}/runs/${run._id}`,
        }));
      return { runs };
    } catch (caught) {
      throw new Error(plainError(caught));
    }
  },
});
