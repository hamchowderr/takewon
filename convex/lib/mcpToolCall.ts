import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { type McpCallContext, ToolSaid } from "./mcp/types";
import { type Caller, text } from "./mcpViews";

/** What a tool is called with: who calls, the arguments, and what the app can show. */
export type ToolCall = {
  ctx: ActionCtx;
  caller: Caller;
  organizationId: string;
  userId: string;
  args: Record<string, unknown>;
  context: McpCallContext;
  /** The automation_id given, or a ToolSaid naming what is missing. */
  automation: () => string;
  /** The project_id given, or a ToolSaid naming what is missing. */
  project: () => string;
  /** A project's storyboard, as the person may see it. */
  board: (projectId: string) => ReturnType<typeof readBoard>;
};

/** One tool: what it does with a call. */
export type McpTool = (call: ToolCall) => Promise<unknown>;

/** The tool of that name in a table, never one of an object's own built-in names. */
export function toolIn(tools: Record<string, McpTool>, name: string): McpTool | undefined {
  return Object.hasOwn(tools, name) ? tools[name] : undefined;
}

function readBoard(ctx: ActionCtx, organizationId: string, userId: string, projectId: string) {
  return ctx.runQuery(internal.storyboards.storyboards.forProjectAs, {
    organizationId,
    userId,
    projectId,
  });
}

/** The id named by `key`, or a ToolSaid saying which tool gives the ids. */
function needId(args: Record<string, unknown>, key: string, from: string): string {
  const id = text(args[key]);
  if (!id) throw new ToolSaid(`${key} is needed. ${from} gives the ids.`);
  return id;
}

export function toolCall(
  ctx: ActionCtx,
  caller: Caller,
  args: Record<string, unknown>,
  context: McpCallContext,
): ToolCall {
  const { organizationId, userId } = caller;
  return {
    ctx,
    caller,
    organizationId,
    userId,
    args,
    context,
    automation: () => needId(args, "automation_id", "list_automations"),
    project: () => needId(args, "project_id", "list_projects"),
    board: (projectId) => readBoard(ctx, organizationId, userId, projectId),
  };
}
