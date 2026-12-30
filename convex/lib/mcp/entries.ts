/**
 * How this server's own pieces (tools, forms, tasks, results) look on the wire. The protocol
 * itself is the official SDK's (sdkServer.ts); these are the shapes we hand it.
 */

import { CLIENT_CAPABILITIES_META_KEY, type ServerContext } from "@modelcontextprotocol/server";
import {
  APPS_EXTENSION,
  TASKS_EXTENSION,
  APP_MIME_TYPE,
  type McpTool,
  type McpForm,
  type McpAnswer,
  type McpTask,
  type McpServer,
} from "./types";

/** Lists that change only with a release: a client may keep them for five minutes. */
export const LIST_CACHE = { ttlMs: 300_000, cacheScope: "private" } as const;
/** Team data changes all the time, so a client reads it again rather than keep it. */
export const NO_CACHE = { ttlMs: 0, cacheScope: "private" } as const;
export const TASK_POLL_MS = 5_000;
export const EVENT_POLL_MS = 30_000;

export const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** What the client says it can do, on a 2026-07-28 request. */
export const clientCapabilities = (ctx: ServerContext): unknown =>
  (ctx.mcpReq.envelope as Record<string, unknown> | undefined)?.[CLIENT_CAPABILITIES_META_KEY];

export function toolEntry(tool: McpTool, apps: boolean) {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
    ...(tool.icons ? { icons: tool.icons } : {}),
    annotations: {
      title: tool.title,
      readOnlyHint: tool.readOnly,
      destructiveHint: !tool.readOnly && tool.destructive !== false,
      idempotentHint: tool.idempotent ?? tool.readOnly,
      openWorldHint: tool.openWorld ?? false,
    },
    ...(apps && tool.appUri ? { _meta: { ui: { resourceUri: tool.appUri } } } : {}),
  };
}

/** Whether the client says it can show MCP Apps pages. */
export function showsApps(capabilities: unknown): boolean {
  if (!isObject(capabilities) || !isObject(capabilities.extensions)) return false;
  const ui = capabilities.extensions[APPS_EXTENSION];
  if (!isObject(ui)) return false;
  return !Array.isArray(ui.mimeTypes) || ui.mimeTypes.includes(APP_MIME_TYPE);
}

/** Whether the client says it can show forms (an empty elicitation entry means forms). */
export function showsForms(capabilities: unknown): boolean {
  if (!isObject(capabilities) || !isObject(capabilities.elicitation)) return false;
  const elicitation = capabilities.elicitation;
  return Object.keys(elicitation).length === 0 || "form" in elicitation;
}

/** Whether the client says it follows tasks. */
export function followsTasks(capabilities: unknown): boolean {
  return (
    isObject(capabilities) &&
    isObject(capabilities.extensions) &&
    isObject(capabilities.extensions[TASKS_EXTENSION])
  );
}

/** A form as an elicitation request. */
export function elicitation(form: McpForm) {
  return {
    method: "elicitation/create" as const,
    params: {
      mode: "form" as const,
      message: form.message,
      requestedSchema: {
        type: "object" as const,
        properties: form.fields,
        ...(form.required?.length ? { required: form.required } : {}),
      },
    },
  };
}

export const formRequests = (forms: Record<string, McpForm>) =>
  Object.fromEntries(Object.entries(forms).map(([key, form]) => [key, elicitation(form)]));

/** The person's answers, as the client sent them back, keeping only well-formed ones. */
export function answersOf(value: unknown): Record<string, McpAnswer> {
  if (!isObject(value)) return {};
  const answers: Record<string, McpAnswer> = {};
  for (const [key, answer] of Object.entries(value)) {
    if (!isObject(answer)) continue;
    const action = answer.action;
    if (action !== "accept" && action !== "decline" && action !== "cancel") continue;
    answers[key] = { action, content: isObject(answer.content) ? answer.content : {} };
  }
  return answers;
}

/** A tool's result as MCP sends it: as text, as structured content, and its file links. */
export function toolResult(server: McpServer, result: unknown, isError = false) {
  const links = isError ? [] : (server.links?.(result) ?? []);
  return {
    content: [
      { type: "text" as const, text: JSON.stringify(result, null, 2) },
      ...links.map((link) => ({ type: "resource_link" as const, ...link })),
    ],
    structuredContent: (Array.isArray(result) ? { items: result } : result) as Record<
      string,
      unknown
    >,
    isError,
  };
}

/** A task as tasks/get and tools/call send it. */
export function taskEntry(server: McpServer, task: McpTask) {
  return {
    taskId: task.taskId,
    status: task.status,
    ...(task.statusMessage ? { statusMessage: task.statusMessage } : {}),
    createdAt: task.createdAt,
    lastUpdatedAt: task.lastUpdatedAt,
    ttlMs: null,
    pollIntervalMs: TASK_POLL_MS,
    ...(task.status === "completed"
      ? { result: toolResult(server, task.result, task.isError === true) }
      : {}),
    ...(task.status === "input_required" && task.forms
      ? { inputRequests: formRequests(task.forms) }
      : {}),
  };
}
