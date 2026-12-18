import { STARTERS } from "@takewon/automation-core";
import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import {
  allowedInChatgpt,
  chatgptIndex,
  NOT_IN_CHATGPT,
  stepOfTool,
  stepsNotForChatgpt,
} from "./mcpChatgpt";
import { type McpCallContext, type McpForm, NeedsInput, StartedTask, ToolSaid } from "./mcp/types";
import { CONTENT_TOOLS } from "./mcpCallContent";
import { type McpTool, toolCall, toolIn } from "./mcpToolCall";
import { automationLink, type Caller, count, text } from "./mcpViews";

type Brief = {
  name: string;
  on: boolean;
  starts_with: string;
  uploads: { id: string; name: string }[];
};

/** Which file to run on: one of the latest uploads, a link, or neither. */
function fileForm(brief: Brief): McpForm {
  return {
    message: `Which file should "${brief.name}" run on? Pick an upload or paste a link. Leave both empty to run it without a file.`,
    fields: {
      ...(brief.uploads.length
        ? {
            upload_id: {
              type: "string",
              title: "An upload",
              oneOf: brief.uploads.map((upload) => ({ const: upload.id, title: upload.name })),
            },
          }
        : {}),
      file_url: {
        type: "string",
        format: "uri",
        title: brief.uploads.length ? "Or a link to a file" : "A link to a file",
        description: "Starting with https://",
      },
    },
  };
}

/** The decision on a review a run is waiting at, asked inside a task. */
export function reviewForm(
  approval: { step: string; files: string[] },
  automation: string,
): McpForm {
  const shown = approval.files.slice(0, 10);
  return {
    message: [
      `"${automation}" is waiting at ${approval.step} for your decision.`,
      shown.length ? `Files to look at:\n${shown.join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    fields: {
      decision: {
        type: "string",
        title: "Decision",
        oneOf: [
          { const: "approve", title: "Approve" },
          { const: "send_back", title: "Send back" },
        ],
      },
      reason: { type: "string", title: "If sending back, what should change", maxLength: 500 },
    },
    required: ["decision"],
  };
}

export const answerText = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** A workflow's client: cleared with null, set with an id, or left as it is. */
function workflowClient(given: unknown): { clientId?: string | null } {
  if (given === null) return { clientId: null };
  const id = text(given);
  return id ? { clientId: id } : {};
}

/** The review settings given for a workflow, leaving out what was not given. */
function workflowReview(review: Record<string, unknown>) {
  const unit = text(review.time_limit_unit);
  const timeUp = text(review.when_time_up);
  return {
    ...(typeof review.on === "boolean" ? { on: review.on } : {}),
    ...(Array.isArray(review.reviewers)
      ? { reviewers: review.reviewers.filter((id) => typeof id === "string") }
      : {}),
    ...(typeof review.time_limit === "number" ? { timeLimit: review.time_limit } : {}),
    // Checked by the mutation's own validator; a wrong value comes back as a tool error.
    ...(unit ? { timeLimitUnit: unit as never } : {}),
    ...(timeUp ? { whenTimeUp: timeUp as never } : {}),
  };
}

/** The tools for automations, runs, approvals and workflows. */
const TOOLS: Record<string, McpTool> = {
  list_automations: async ({ ctx, organizationId }) => {
    return await ctx.runQuery(internal.mcp.mcp.automations, { organizationId });
  },
  describe_automation: async ({ ctx, organizationId, automation, caller }) => {
    const described = await ctx.runQuery(internal.agent.automationsForAgent.describeAs, {
      organizationId,
      automationId: automation(),
    });
    if (!caller.chatgpt) return described;
    // ChatGPT is offered only the follow-ons made of editing steps.
    return {
      ...described,
      followOns: (described.followOns ?? []).filter((each: { id: string }) => {
        const starter = STARTERS.find((one) => one.id === each.id);
        return (
          starter !== undefined && stepsNotForChatgpt(starter.nodes, (type) => type).length === 0
        );
      }),
    };
  },
  list_step_types: async ({ ctx, organizationId, caller }) => {
    const listed = await ctx.runQuery(internal.agent.automationsForAgent.nodeTypesAs, {
      organizationId,
      type: "",
    });
    return caller.chatgpt && typeof listed.index === "string"
      ? { index: chatgptIndex(listed.index) }
      : listed;
  },
  describe_step_type: async ({ ctx, organizationId, args, caller }) => {
    const type = text(args.type);
    if (!type) throw new ToolSaid("type is needed. list_step_types names every kind.");
    if (caller.chatgpt && !allowedInChatgpt(type)) {
      throw new ToolSaid(`${NOT_IN_CHATGPT} ${type} is not one of them.`);
    }
    return await ctx.runQuery(internal.agent.automationsForAgent.nodeTypesAs, {
      organizationId,
      type,
    });
  },
  create_automation: async ({ ctx, organizationId, userId, args }) => {
    const named = text(args.name);
    if (!named) throw new ToolSaid("Give the automation a name.");
    const id = await ctx.runMutation(internal.agent.automationsForAgent.createAs, {
      organizationId,
      userId,
      name: named,
    });
    return { automation_id: id, address: automationLink(id) };
  },
  set_up_follow_on: async ({ ctx, organizationId, userId, args, automation, caller }) => {
    const followOn = text(args.follow_on);
    if (!followOn) throw new ToolSaid("follow_on is needed. describe_automation lists them.");
    const made = await ctx.runMutation(internal.automations.automationFollowOns.setUpFollowOnAs, {
      organizationId,
      userId,
      automationId: automation(),
      starterId: followOn,
      editingOnly: caller.chatgpt === true,
    });
    return {
      automation_id: made.automationId,
      address: automationLink(made.automationId),
      on: made.on,
      problem: made.problem,
    };
  },
  change_automation: async ({ ctx, organizationId, userId, args, automation, caller }) => {
    const id = automation();
    const operations = Array.isArray(args.operations) ? args.operations : [];
    if (caller.chatgpt) {
      const added = operations
        .map((each) => (each && typeof each === "object" ? (each as Record<string, unknown>) : {}))
        .filter((each) => each.op === "add" && typeof each.type === "string")
        .map((each) => each.type as string)
        .filter((type) => !allowedInChatgpt(type));
      if (added.length > 0) {
        throw new ToolSaid(
          `${NOT_IN_CHATGPT} Nothing was changed: ${[...new Set(added)].join(", ")} can be added in takewon itself.`,
        );
      }
    }
    const changed = await ctx.runMutation(internal.agent.automationsForAgent.changeAs, {
      organizationId,
      userId,
      automationId: id,
      // Checked by the mutation's own validator; a wrong shape comes back as a tool error.
      operations: operations.map(asSent) as never,
    });
    return { automation_id: id, address: automationLink(id), ...changed };
  },
  publish_automation: async ({ ctx, organizationId, userId, automation, caller }) => {
    return await ctx.runMutation(internal.mcp.mcp.publish, {
      organizationId,
      userId,
      automationId: automation(),
      editingOnly: caller.chatgpt === true,
    });
  },
  switch_automation: async ({ ctx, organizationId, args, automation, caller, context }) => {
    if (typeof args.on !== "boolean") throw new ToolSaid("on is needed: true or false.");
    const id = automation();
    if (args.on && context.forms) {
      // From then on it runs by itself, so the person says so in the chat first.
      const answer = context.answers.switch_on;
      if (!answer) {
        const brief = await ctx.runQuery(internal.mcp.mcp.brief, {
          organizationId,
          automationId: id,
        });
        if (!brief.on) {
          return new NeedsInput({
            switch_on: {
              message: `Switch on "${brief.name}"? From then on it runs by itself on: ${brief.starts_with.toLowerCase()}.`,
              fields: {},
            },
          });
        }
      } else if (answer.action !== "accept") {
        throw new ToolSaid("The person chose not to switch it on, so it stays off.");
      }
    }
    return await ctx.runMutation(internal.mcp.mcp.setOn, {
      organizationId,
      automationId: id,
      on: args.on,
      editingOnly: caller.chatgpt === true,
    });
  },
  list_approvals: async ({ ctx, organizationId, userId }) => {
    return await ctx.runQuery(internal.mcp.mcp.approvals, { organizationId, userId });
  },
  decide_approval: async ({ ctx, organizationId, userId, args, context }) => {
    const approvalId = text(args.approval_id);
    if (!approvalId) throw new ToolSaid("approval_id is needed. list_approvals gives the ids.");
    if (args.decision !== "approve" && args.decision !== "send_back") {
      throw new ToolSaid('decision is needed: "approve" or "send_back".');
    }
    let reason = typeof args.reason === "string" ? args.reason.trim() : undefined;
    if (args.decision === "send_back" && reason === undefined && context.forms) {
      const answer = context.answers.send_back;
      if (!answer) {
        const brief = await ctx.runQuery(internal.mcp.mcp.approvalBrief, {
          organizationId,
          approvalId,
        });
        return new NeedsInput({
          send_back: {
            message: `Send back "${brief.automation}" at ${brief.step}? The run stops there.`,
            fields: {
              reason: { type: "string", title: "What should change", maxLength: 500 },
            },
          },
        });
      }
      if (answer.action !== "accept") {
        throw new ToolSaid("The person did not send it back, so it is still waiting.");
      }
      reason = answerText(answer.content.reason);
    }
    return await ctx.runMutation(internal.mcp.mcp.decide, {
      organizationId,
      userId,
      approvalId,
      approve: args.decision === "approve",
      ...(reason ? { reason } : {}),
    });
  },
  list_uploads: async ({ ctx, organizationId, args }) => {
    return await ctx.runQuery(internal.mcp.mcp.uploads, {
      organizationId,
      limit: count(args.limit, 20, 50),
    });
  },
  start_automation: async ({ ctx, organizationId, userId, args, automation, caller, context }) => {
    const id = automation();
    let uploadId = text(args.upload_id);
    let fileUrl = text(args.file_url);
    if (!uploadId && !fileUrl && context.forms) {
      const answer = context.answers.file;
      if (!answer) {
        const brief = await ctx.runQuery(internal.mcp.mcp.brief, {
          organizationId,
          automationId: id,
        });
        return new NeedsInput({ file: fileForm(brief) });
      }
      if (answer.action !== "accept") {
        throw new ToolSaid("The person closed the form without choosing, so nothing was started.");
      }
      uploadId = text(answer.content.upload_id);
      fileUrl = uploadId ? undefined : text(answer.content.file_url);
    }
    const started = await ctx.runMutation(internal.mcp.mcp.start, {
      organizationId,
      startedBy: userId,
      automationId: id,
      uploadId,
      fileUrl,
      draft: args.version === "draft",
      editingOnly: caller.chatgpt === true,
    });
    // An app showing the run page follows the run there; one that follows tasks gets one.
    if (context.tasks && !context.apps) {
      const now = new Date().toISOString();
      return new StartedTask({
        taskId: started.run_id,
        status: "working",
        statusMessage: `Running "${started.automation}".`,
        createdAt: now,
        lastUpdatedAt: now,
      });
    }
    return started;
  },
  check_run: async ({ ctx, organizationId, userId, args }) => {
    const runId = text(args.run_id);
    if (!runId) throw new ToolSaid("run_id is needed.");
    return await ctx.runQuery(internal.mcp.mcp.run, { organizationId, runId, userId });
  },
  list_runs: async ({ ctx, organizationId, args }) => {
    return await ctx.runQuery(internal.mcp.mcp.runs, {
      organizationId,
      automationId: text(args.automation_id),
      limit: count(args.limit, 10, 50),
    });
  },
  list_workflows: async ({ ctx, organizationId }) => {
    return await ctx.runQuery(internal.automations.workflows.listAs, { organizationId });
  },
  set_up_workflow: async ({ ctx, organizationId, userId, args, automation }) => {
    const kind = text(args.kind);
    return await ctx.runMutation(internal.automations.workflows.setUpAs, {
      organizationId,
      userId,
      automationId: automation(),
      name: text(args.name),
      // Checked by the mutation's own validator; a wrong value comes back as a tool error.
      kind: kind as never,
      ...workflowClient(args.client_id),
      ...(args.review ? { review: workflowReview(args.review as Record<string, unknown>) } : {}),
    });
  },
  switch_workflow: async ({ ctx, organizationId, args, caller }) => {
    const workflowId = text(args.workflow_id);
    if (!workflowId) throw new ToolSaid("workflow_id is needed. list_workflows gives the ids.");
    if (typeof args.on !== "boolean") throw new ToolSaid("on is needed: true or false.");
    return await ctx.runMutation(internal.automations.workflows.switchAs, {
      organizationId,
      workflowId,
      on: args.on,
      editingOnly: caller.chatgpt === true,
    });
  },
};

/** A ConvexError or a wrong-shaped change, said back to the model as a tool error. */
function toolError(caught: unknown): unknown {
  if (caught instanceof ConvexError) {
    const data = caught.data as { message?: string } | string;
    return new ToolSaid(typeof data === "string" ? data : (data.message ?? "That did not work."));
  }
  // A change of the wrong shape fails the mutation's argument check.
  if (caught instanceof Error && /ArgumentValidationError|Validator error/.test(caught.message)) {
    return new ToolSaid(
      "One of the changes is not in a shape change_automation takes. Check each op and its fields against the operations schema.",
    );
  }
  return caught;
}

/** In ChatGPT, an editing step's own tool starts that one step on a file. */
const runStepTool =
  (type: string): McpTool =>
  async ({ ctx, organizationId, userId, args }) => {
    const { upload_id, file_url, ...settings } = args;
    return await ctx.runMutation(internal.mcp.mcp.startStep, {
      organizationId,
      startedBy: userId,
      type,
      settings,
      uploadId: text(upload_id),
      fileUrl: text(file_url),
    });
  };

export async function callTool(
  ctx: ActionCtx,
  caller: Caller,
  name: string,
  args: Record<string, unknown>,
  context: McpCallContext,
): Promise<unknown> {
  const type = caller.chatgpt ? stepOfTool(name) : undefined;
  const tool =
    toolIn(TOOLS, name) ?? toolIn(CONTENT_TOOLS, name) ?? (type ? runStepTool(type) : undefined);
  if (!tool) throw new ToolSaid(`There is no tool called ${name}.`);
  try {
    return await tool(toolCall(ctx, caller, args, context));
  } catch (caught) {
    throw toolError(caught);
  }
}

/** The step list names triggers "trigger:upload"; a change wants the kind "upload". */
function asSent(op: unknown): unknown {
  if (!op || typeof op !== "object") return op;
  const change = op as { op?: unknown; trigger?: { kind?: unknown } };
  if (change.op !== "trigger" && change.op !== "addTrigger") return op;
  if (typeof change.trigger?.kind !== "string") return op;
  const kind = change.trigger.kind.replace(/^trigger:/, "");
  return { ...change, trigger: { ...change.trigger, kind } };
}
