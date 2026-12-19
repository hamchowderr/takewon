import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import {
  EventRefused,
  type McpComplete,
  type McpData,
  type McpEventOccurrence,
  type McpEvents,
  type McpTask,
  type McpTasks,
  ToolSaid,
} from "./mcp/types";
import { answerText, reviewForm } from "./mcpCall";
import type { Caller } from "./mcpViews";

export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-expose-headers": "www-authenticate",
};

type RunView = {
  run_id: string;
  automation: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  error: string | null;
  steps: { step: string; status: string }[];
  approval: {
    approval_id: string;
    step: string;
    asked: unknown;
    you_may_decide: boolean;
    files: string[];
  } | null;
};

/** A run as a task: the chat app follows it, and is asked about a review it reaches. */
export function taskOfRun(run: RunView, forms: boolean): McpTask {
  const base = {
    taskId: run.run_id,
    createdAt: run.started_at,
    lastUpdatedAt: run.finished_at ?? new Date().toISOString(),
  };
  switch (run.status) {
    case "done":
      return { ...base, status: "completed", result: run };
    case "failed":
      // The run went wrong, not the protocol: the task completes with an error result.
      return { ...base, status: "completed", result: run, isError: true };
    case "cancelled":
      return { ...base, status: "cancelled", statusMessage: "The run was stopped." };
  }
  const approval = run.approval;
  if (approval) {
    if (approval.you_may_decide && forms) {
      return {
        ...base,
        status: "input_required",
        statusMessage: `Waiting at ${approval.step} for your decision.`,
        forms: { [`review:${approval.approval_id}`]: reviewForm(approval, run.automation) },
      };
    }
    const asked = Array.isArray(approval.asked)
      ? approval.asked.join(" or ")
      : "someone on the team";
    return {
      ...base,
      status: "working",
      statusMessage: `Waiting at ${approval.step} for ${asked} to decide.`,
    };
  }
  const at = run.steps.findIndex((step) => step.status !== "done" && step.status !== "skipped");
  return {
    ...base,
    status: "working",
    statusMessage:
      at >= 0 ? `Step ${at + 1} of ${run.steps.length}: ${run.steps[at].step}.` : "Finishing.",
  };
}

/** The team's runs, as tasks for chat apps that follow tasks. */
export function tasksFor(ctx: ActionCtx, caller: Caller): McpTasks {
  const { organizationId, userId } = caller;
  const runOf = async (taskId: string) => {
    try {
      return (await ctx.runQuery(internal.mcp.mcp.run, {
        organizationId,
        runId: taskId,
        userId,
      })) as RunView;
    } catch (caught) {
      if (caught instanceof ConvexError) return null;
      throw caught;
    }
  };
  return {
    get: async (taskId, context) => {
      const run = await runOf(taskId);
      return run ? taskOfRun(run, context.forms) : null;
    },
    update: async (taskId, answers) => {
      const run = await runOf(taskId);
      if (!run) throw new ToolSaid(`There is no task ${taskId || "(none)"}.`);
      for (const [key, answer] of Object.entries(answers)) {
        const approvalId = /^review:(.+)$/.exec(key)?.[1];
        if (!approvalId || answer.action !== "accept") continue;
        const decision = answerText(answer.content.decision);
        if (decision !== "approve" && decision !== "send_back") continue;
        const reason = answerText(answer.content.reason);
        try {
          await ctx.runMutation(internal.mcp.mcp.decide, {
            organizationId,
            userId,
            approvalId,
            approve: decision === "approve",
            ...(decision === "send_back" && reason ? { reason } : {}),
          });
        } catch (caught) {
          if (caught instanceof ConvexError) {
            const data = caught.data as { message?: string } | string;
            throw new ToolSaid(
              typeof data === "string" ? data : (data.message ?? "That did not work."),
            );
          }
          throw caught;
        }
      }
    },
    cancel: async (taskId) => {
      try {
        await ctx.runMutation(internal.mcp.mcp.cancel, { organizationId, runId: taskId });
      } catch (caught) {
        if (caught instanceof ConvexError)
          throw new ToolSaid(`There is no task ${taskId || "(none)"}.`);
        throw caught;
      }
    },
  };
}

const AUTOMATION_URI = "takewon://automations/";

const RUN_URI = "takewon://runs/";

/** The team's automations and runs as resources an app can attach to the chat. */
export function dataFor(ctx: ActionCtx, caller: Caller): McpData {
  const { organizationId, userId } = caller;
  const json = (uri: string, value: unknown) => ({
    uri,
    name: uri,
    mimeType: "application/json",
    text: JSON.stringify(value, null, 2),
  });
  return {
    list: async () => {
      const automations = await ctx.runQuery(internal.mcp.mcp.automationEntries, {
        organizationId,
      });
      return automations.map((automation) => ({
        uri: `${AUTOMATION_URI}${automation.automation_id}`,
        name: automation.name,
        title: automation.name,
        description: `Automation. Starts with: ${automation.starts_with.toLowerCase()}.`,
        mimeType: "application/json",
      }));
    },
    templates: [
      {
        uriTemplate: `${AUTOMATION_URI}{automation_id}`,
        name: "automation",
        title: "An automation",
        description:
          "One of the team's automations: what starts it, its steps and what stops it running.",
        mimeType: "application/json",
      },
      {
        uriTemplate: `${RUN_URI}{run_id}`,
        name: "run",
        title: "A run",
        description:
          "How one run went: each step, errors, the files it made and any approval it waits at.",
        mimeType: "application/json",
      },
    ],
    read: async (uri) => {
      try {
        if (uri.startsWith(AUTOMATION_URI)) {
          const automationId = decodeURIComponent(uri.slice(AUTOMATION_URI.length));
          const described = await ctx.runQuery(internal.agent.automationsForAgent.describeAs, {
            organizationId,
            automationId,
          });
          return json(uri, described);
        }
        if (uri.startsWith(RUN_URI)) {
          const runId = decodeURIComponent(uri.slice(RUN_URI.length));
          return json(
            uri,
            await ctx.runQuery(internal.mcp.mcp.run, { organizationId, runId, userId }),
          );
        }
      } catch (caught) {
        // Not on this team, or no such thing: the protocol answers "not found".
        if (caught instanceof ConvexError) return null;
        throw caught;
      }
      return null;
    },
  };
}

/** Best matches first: names that start with what was typed, then names that contain it. */
export function matching(values: string[], typed: string): string[] {
  const wanted = typed.trim().toLowerCase();
  const unique = [...new Set(values)];
  if (!wanted) return unique;
  const starts = unique.filter((value) => value.toLowerCase().startsWith(wanted));
  const contains = unique.filter(
    (value) => !value.toLowerCase().startsWith(wanted) && value.toLowerCase().includes(wanted),
  );
  return [...starts, ...contains];
}

/** Suggestions as the person fills in a prompt or an address. */
export function completeFor(ctx: ActionCtx, caller: Caller): McpComplete {
  const { organizationId } = caller;
  const automationNames = async () =>
    (await ctx.runQuery(internal.mcp.mcp.automationEntries, { organizationId })).map(
      (each) => each.name,
    );
  return async (ref, argument) => {
    if (ref.type === "ref/prompt") {
      if (
        argument.name === "automation" &&
        (ref.name === "run_automation" || ref.name === "how_runs_went")
      ) {
        return matching(await automationNames(), argument.value);
      }
      if (argument.name === "file" && ref.name === "run_automation") {
        return matching(
          await ctx.runQuery(internal.mcp.mcp.suggestions, { organizationId, of: "uploads" }),
          argument.value,
        );
      }
      return [];
    }
    if (ref.uri === `${AUTOMATION_URI}{automation_id}` && argument.name === "automation_id") {
      const automations = await ctx.runQuery(internal.mcp.mcp.automationEntries, {
        organizationId,
      });
      const typed = argument.value.trim().toLowerCase();
      return automations
        .filter(
          (each) =>
            !typed ||
            each.automation_id.toLowerCase().startsWith(typed) ||
            each.name.toLowerCase().includes(typed),
        )
        .map((each) => each.automation_id);
    }
    if (ref.uri === `${RUN_URI}{run_id}` && argument.name === "run_id") {
      return matching(
        await ctx.runQuery(internal.mcp.mcp.suggestions, { organizationId, of: "runs" }),
        argument.value,
      );
    }
    return [];
  };
}

const RUN_PAYLOAD = {
  type: "object",
  properties: {
    run_id: { type: "string" },
    automation_id: { type: "string" },
    automation: { type: "string" },
    status: { type: "string", enum: ["done", "failed", "cancelled"] },
    finished_at: { type: "string", format: "date-time" },
    error: { type: ["string", "null"] },
    files: { type: "array", items: { type: "string" } },
    address: { type: "string" },
  },
};

const APPROVAL_PAYLOAD = {
  type: "object",
  properties: {
    approval_id: { type: "string" },
    run_id: { type: "string" },
    automation: { type: "string" },
    step: { type: "string" },
    asked: { type: ["string", "array"], items: { type: "string" } },
    you_may_decide: { type: "boolean" },
    files: { type: "array", items: { type: "string" } },
    address: { type: "string" },
  },
};

/** A poll cursor is the moment of the last event handed out. */
const cursorAt = (cursor: string | null): number | null => {
  const at = cursor ? /^t:(\d+)$/.exec(cursor) : null;
  return at ? Number(at[1]) : null;
};

/** Run and approval events, polled: nothing is held per client, the cursor is a moment. */
export function eventsFor(ctx: ActionCtx, caller: Caller): McpEvents {
  const { organizationId, userId } = caller;
  return {
    types: [
      {
        name: "run.finished",
        description: "A run of one of the team's automations ended: done, failed or stopped.",
        inputSchema: {
          type: "object",
          properties: {
            automation_id: { type: "string", description: "Only this automation's runs." },
          },
        },
        payloadSchema: RUN_PAYLOAD,
      },
      {
        name: "approval.waiting",
        description:
          "A run reached an Approval step or a workflow's review and waits for someone to decide.",
        inputSchema: { type: "object", properties: {} },
        payloadSchema: APPROVAL_PAYLOAD,
      },
    ],
    poll: async ({ name, args, cursor, maxAgeMs, most }) => {
      const now = Date.now();
      const from = cursorAt(cursor);
      if (cursor !== null && from === null) {
        throw new EventRefused(
          -32602,
          "That cursor did not come from this server. Poll with null to start from now.",
        );
      }
      // A null cursor starts from now: nothing is replayed.
      if (from === null)
        return { events: [], cursor: `t:${now}`, truncated: false, hasMore: false };
      const floor = maxAgeMs !== null ? Math.max(from, now - maxAgeMs) : from;
      let found: { at: number; event: McpEventOccurrence }[];
      if (name === "run.finished") {
        const automationId =
          typeof args.automation_id === "string" ? args.automation_id : undefined;
        const ended = await ctx.runQuery(internal.mcp.mcp.finishedRuns, {
          organizationId,
          after: floor,
          automationId,
          most,
        });
        found = ended.map(({ finished, ...run }) => ({
          at: finished,
          event: {
            eventId: `${run.run_id}:${run.status}`,
            name,
            timestamp: new Date(finished).toISOString(),
            data: run,
          },
        }));
      } else {
        const { approvals } = await ctx.runQuery(internal.mcp.mcp.approvals, {
          organizationId,
          userId,
        });
        found = approvals
          .map((approval) => ({ at: Date.parse(approval.waiting_since), approval }))
          .filter((each) => each.at > floor)
          .sort((a, b) => a.at - b.at)
          .map(({ at, approval }) => ({
            at,
            event: {
              eventId: approval.approval_id,
              name,
              timestamp: approval.waiting_since,
              data: {
                approval_id: approval.approval_id,
                run_id: approval.run_id,
                automation: approval.automation,
                step: approval.step,
                asked: approval.asked,
                you_may_decide: approval.you_may_decide,
                files: approval.files,
                address: approval.address,
              },
            },
          }));
      }
      const batch = found.slice(0, most);
      const hasMore = found.length > most;
      const last = batch.at(-1)?.at;
      return {
        events: batch.map((each) => each.event),
        // With more to come, the next poll carries on from the last one handed out.
        cursor: `t:${hasMore && last !== undefined ? last : Math.max(floor, last ?? 0, hasMore ? 0 : now)}`,
        truncated: floor > from,
        hasMore,
      };
    },
  };
}
