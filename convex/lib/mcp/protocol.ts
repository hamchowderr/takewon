import {
  APPS_EXTENSION,
  SKILLS_EXTENSION,
  TASKS_EXTENSION,
  EVENTS_EXTENSION,
  APP_MIME_TYPE,
  type McpTool,
  type McpForm,
  type McpAnswer,
  type McpTask,
  type McpResource,
  type McpSkill,
  type McpServer,
} from "./types";

export type Message = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
export type Params = Record<string, unknown>;

export const LIST_CACHE = { ttlMs: 300_000, cacheScope: "private" } as const;
const TASK_POLL_MS = 5_000;
export const EVENT_POLL_MS = 30_000;
/** Team data changes all the time, so a client reads it again rather than keep it. */
export const NO_CACHE = { ttlMs: 0, cacheScope: "private" } as const;

export const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function failure(
  id: unknown,
  code: number,
  message: string,
  status: number,
  data?: unknown,
) {
  return {
    status,
    body: { jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data ? { data } : {}) } },
  };
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function header(headers: Headers, name: string): string | null {
  const value = headers.get(name);
  if (value === null) return null;
  const encoded = /^=\?base64\?(.*)\?=$/.exec(value.trim());
  if (!encoded) return value.trim();
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(encoded[1]), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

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

export const resourceEntry = (resource: Omit<McpResource, "text">) => ({
  uri: resource.uri,
  name: resource.name,
  ...(resource.title ? { title: resource.title } : {}),
  ...(resource.description ? { description: resource.description } : {}),
  mimeType: resource.mimeType,
});

export async function skillEntry(skill: McpSkill) {
  return {
    uri: `skill://${skill.name}/SKILL.md`,
    frontmatter: { name: skill.name, description: skill.description },
    resources: await Promise.all(
      skill.files.map(async (file) => ({
        uri: file.uri,
        digest: `sha256:${await sha256(file.text)}`,
        size: new TextEncoder().encode(file.text).length,
      })),
    ),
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

export function capabilities(server: McpServer, modern: boolean) {
  return {
    tools: { listChanged: false },
    resources: { subscribe: false, listChanged: false },
    ...(server.prompts?.length ? { prompts: { listChanged: false } } : {}),
    ...(server.complete ? { completions: {} } : {}),
    extensions: {
      [APPS_EXTENSION]: { mimeTypes: [APP_MIME_TYPE] },
      ...(server.skills.length > 0 ? { [SKILLS_EXTENSION]: {} } : {}),
      // Tasks as 2026-07-28 has them; older clients knew an earlier, different kind.
      ...(server.tasks && modern ? { [TASKS_EXTENSION]: {} } : {}),
      ...(server.events && modern ? { [EVENTS_EXTENSION]: {} } : {}),
    },
  };
}

/** A form as an elicitation request. */
export function elicitation(form: McpForm) {
  return {
    method: "elicitation/create",
    params: {
      mode: "form",
      message: form.message,
      requestedSchema: {
        type: "object",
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
      { type: "text", text: JSON.stringify(result, null, 2) },
      ...links.map((link) => ({ type: "resource_link", ...link })),
    ],
    structuredContent: Array.isArray(result) ? { items: result } : result,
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
