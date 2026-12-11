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
import { type McpCallContext, type McpForm, NeedsInput, StartedTask, ToolSaid } from "./mcpServer";
import { NOT_CONTENT_TOOL, callContentTool } from "./mcpCallContent";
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

export async function callTool(
  ctx: ActionCtx,
  caller: Caller,
  name: string,
  args: Record<string, unknown>,
  context: McpCallContext,
): Promise<unknown> {
  const { organizationId, userId } = caller;
  const automation = () => {
    const id = text(args.automation_id);
    if (!id) throw new ToolSaid("automation_id is needed. list_automations gives the ids.");
    return id;
  };
  try {
    switch (name) {
      case "list_automations":
        return await ctx.runQuery(internal.mcp.automations, { organizationId });
      case "describe_automation": {
        const described = await ctx.runQuery(internal.automationsForAgent.describeAs, {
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
              starter !== undefined &&
              stepsNotForChatgpt(starter.nodes, (type) => type).length === 0
            );
          }),
        };
      }
      case "list_step_types": {
        const listed = await ctx.runQuery(internal.automationsForAgent.nodeTypesAs, {
          organizationId,
          type: "",
        });
        return caller.chatgpt && typeof listed.index === "string"
          ? { index: chatgptIndex(listed.index) }
          : listed;
      }
      case "describe_step_type": {
        const type = text(args.type);
        if (!type) throw new ToolSaid("type is needed. list_step_types names every kind.");
        if (caller.chatgpt && !allowedInChatgpt(type)) {
          throw new ToolSaid(`${NOT_IN_CHATGPT} ${type} is not one of them.`);
        }
        return await ctx.runQuery(internal.automationsForAgent.nodeTypesAs, {
          organizationId,
          type,
        });
      }
      case "create_automation": {
        const named = text(args.name);
        if (!named) throw new ToolSaid("Give the automation a name.");
        const id = await ctx.runMutation(internal.automationsForAgent.createAs, {
          organizationId,
          userId,
          name: named,
        });
        return { automation_id: id, address: automationLink(id) };
      }
      case "set_up_follow_on": {
        const followOn = text(args.follow_on);
        if (!followOn) throw new ToolSaid("follow_on is needed. describe_automation lists them.");
        const made = await ctx.runMutation(internal.automationFollowOns.setUpFollowOnAs, {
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
      }
      case "change_automation": {
        const id = automation();
        const operations = Array.isArray(args.operations) ? args.operations : [];
        if (caller.chatgpt) {
          const added = operations
            .map((each) =>
              each && typeof each === "object" ? (each as Record<string, unknown>) : {},
            )
            .filter((each) => each.op === "add" && typeof each.type === "string")
            .map((each) => each.type as string)
            .filter((type) => !allowedInChatgpt(type));
          if (added.length > 0) {
            throw new ToolSaid(
              `${NOT_IN_CHATGPT} Nothing was changed: ${[...new Set(added)].join(", ")} can be added in takewon itself.`,
            );
          }
        }
        const changed = await ctx.runMutation(internal.automationsForAgent.changeAs, {
          organizationId,
          userId,
          automationId: id,
          // Checked by the mutation's own validator; a wrong shape comes back as a tool error.
          operations: operations.map(asSent) as never,
        });
        return { automation_id: id, address: automationLink(id), ...changed };
      }
      case "publish_automation":
        return await ctx.runMutation(internal.mcp.publish, {
          organizationId,
          userId,
          automationId: automation(),
          editingOnly: caller.chatgpt === true,
        });
      case "switch_automation": {
        if (typeof args.on !== "boolean") throw new ToolSaid("on is needed: true or false.");
        const id = automation();
        if (args.on && context.forms) {
          // From then on it runs by itself, so the person says so in the chat first.
          const answer = context.answers.switch_on;
          if (!answer) {
            const brief = await ctx.runQuery(internal.mcp.brief, {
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
        return await ctx.runMutation(internal.mcp.setOn, {
          organizationId,
          automationId: id,
          on: args.on,
          editingOnly: caller.chatgpt === true,
        });
      }
      case "list_approvals":
        return await ctx.runQuery(internal.mcp.approvals, { organizationId, userId });
      case "decide_approval": {
        const approvalId = text(args.approval_id);
        if (!approvalId) throw new ToolSaid("approval_id is needed. list_approvals gives the ids.");
        if (args.decision !== "approve" && args.decision !== "send_back") {
          throw new ToolSaid('decision is needed: "approve" or "send_back".');
        }
        let reason = typeof args.reason === "string" ? args.reason.trim() : undefined;
        if (args.decision === "send_back" && reason === undefined && context.forms) {
          const answer = context.answers.send_back;
          if (!answer) {
            const brief = await ctx.runQuery(internal.mcp.approvalBrief, {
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
        return await ctx.runMutation(internal.mcp.decide, {
          organizationId,
          userId,
          approvalId,
          approve: args.decision === "approve",
          ...(reason ? { reason } : {}),
        });
      }
      case "list_uploads":
        return await ctx.runQuery(internal.mcp.uploads, {
          organizationId,
          limit: count(args.limit, 20, 50),
        });
      case "start_automation": {
        const id = automation();
        let uploadId = text(args.upload_id);
        let fileUrl = text(args.file_url);
        if (!uploadId && !fileUrl && context.forms) {
          const answer = context.answers.file;
          if (!answer) {
            const brief = await ctx.runQuery(internal.mcp.brief, {
              organizationId,
              automationId: id,
            });
            return new NeedsInput({ file: fileForm(brief) });
          }
          if (answer.action !== "accept") {
            throw new ToolSaid(
              "The person closed the form without choosing, so nothing was started.",
            );
          }
          uploadId = text(answer.content.upload_id);
          fileUrl = uploadId ? undefined : text(answer.content.file_url);
        }
        const started = await ctx.runMutation(internal.mcp.start, {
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
      }
      case "check_run": {
        const runId = text(args.run_id);
        if (!runId) throw new ToolSaid("run_id is needed.");
        return await ctx.runQuery(internal.mcp.run, { organizationId, runId, userId });
      }
      case "list_runs":
        return await ctx.runQuery(internal.mcp.runs, {
          organizationId,
          automationId: text(args.automation_id),
          limit: count(args.limit, 10, 50),
        });
      case "list_workflows":
        return await ctx.runQuery(internal.workflows.listAs, { organizationId });
      case "set_up_workflow": {
        const review = (args.review ?? {}) as Record<string, unknown>;
        const kind = text(args.kind);
        const limit = typeof review.time_limit === "number" ? review.time_limit : undefined;
        const unit = text(review.time_limit_unit);
        const timeUp = text(review.when_time_up);
        return await ctx.runMutation(internal.workflows.setUpAs, {
          organizationId,
          userId,
          automationId: automation(),
          name: text(args.name),
          // Checked by the mutation's own validator; a wrong value comes back as a tool error.
          kind: kind as never,
          ...(args.client_id === null
            ? { clientId: null }
            : text(args.client_id)
              ? { clientId: text(args.client_id) }
              : {}),
          ...(args.review
            ? {
                review: {
                  ...(typeof review.on === "boolean" ? { on: review.on } : {}),
                  ...(Array.isArray(review.reviewers)
                    ? { reviewers: review.reviewers.filter((id) => typeof id === "string") }
                    : {}),
                  ...(limit !== undefined ? { timeLimit: limit } : {}),
                  ...(unit ? { timeLimitUnit: unit as never } : {}),
                  ...(timeUp ? { whenTimeUp: timeUp as never } : {}),
                },
              }
            : {}),
        });
      }
      case "switch_workflow": {
        const workflowId = text(args.workflow_id);
        if (!workflowId) throw new ToolSaid("workflow_id is needed. list_workflows gives the ids.");
        if (typeof args.on !== "boolean") throw new ToolSaid("on is needed: true or false.");
        return await ctx.runMutation(internal.workflows.switchAs, {
          organizationId,
          workflowId,
          on: args.on,
          editingOnly: caller.chatgpt === true,
        });
      }
      default: {
        const answer = await callContentTool(ctx, caller, name, args);
        if (answer !== NOT_CONTENT_TOOL) return answer;
        const type = caller.chatgpt ? stepOfTool(name) : undefined;
        if (!type) throw new ToolSaid(`There is no tool called ${name}.`);
        const { upload_id, file_url, ...settings } = args;
        return await ctx.runMutation(internal.mcp.startStep, {
          organizationId,
          startedBy: userId,
          type,
          settings,
          uploadId: text(upload_id),
          fileUrl: text(file_url),
        });
      }
    }
  } catch (caught) {
    if (caught instanceof ConvexError) {
      const data = caught.data as { message?: string } | string;
      throw new ToolSaid(typeof data === "string" ? data : (data.message ?? "That did not work."));
    }
    // A change of the wrong shape fails the mutation's argument check.
    if (caught instanceof Error && /ArgumentValidationError|Validator error/.test(caught.message)) {
      throw new ToolSaid(
        "One of the changes is not in a shape change_automation takes. Check each op and its fields against the operations schema.",
      );
    }
    throw caught;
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
