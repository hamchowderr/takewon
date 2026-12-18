/**
 * One small handler per MCP method. Each gets the parsed request and answers it, or
 * returns null when this server does not offer the method to this client.
 */

import {
  MODERN_VERSIONS,
  LEGACY_VERSIONS,
  TASKS_EXTENSION,
  NeedsInput,
  StartedTask,
  type McpComplete,
  type McpCallContext,
  EventRefused,
  type McpResource,
  type McpServer,
  ToolSaid,
  type McpReply,
} from "./types";
import {
  type Params,
  LIST_CACHE,
  EVENT_POLL_MS,
  NO_CACHE,
  isObject,
  failure,
  toolEntry,
  resourceEntry,
  skillEntry,
  capabilities,
  formRequests,
  answersOf,
  toolResult,
  taskEntry,
} from "./protocol";

/** One request, parsed, with what the client can do and how to answer it. */
export type McpCall = {
  id: unknown;
  method: string;
  given: Params;
  modern: boolean;
  apps: boolean;
  forms: boolean;
  tasks: boolean;
  server: McpServer;
  answer: (result: Record<string, unknown>) => McpReply;
  cached: (result: Record<string, unknown>) => McpReply;
};

type Handler = (call: McpCall) => McpReply | null | Promise<McpReply | null>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const objectOr = (value: unknown): Record<string, unknown> => (isObject(value) ? value : {});
const notFound = (id: unknown, what: string, value: string, data?: unknown) =>
  failure(id, -32602, `There is no ${what} ${value || "(none)"}.`, 400, data);

/** Runs work that may throw ToolSaid, answering that with `said`. */
async function unlessSaid(
  work: () => Promise<McpReply>,
  said: (caught: ToolSaid) => McpReply,
): Promise<McpReply> {
  try {
    return await work();
  } catch (caught) {
    if (!(caught instanceof ToolSaid)) throw caught;
    return said(caught);
  }
}

const discover: Handler = ({ server, answer }) =>
  answer({
    supportedVersions: MODERN_VERSIONS,
    capabilities: capabilities(server, true),
    instructions: server.instructions,
    ...LIST_CACHE,
  });

const initialize: Handler = ({ server, given, answer }) => {
  const wanted = text(given.protocolVersion);
  return answer({
    protocolVersion: LEGACY_VERSIONS.includes(wanted) ? wanted : LEGACY_VERSIONS[0],
    capabilities: capabilities(server, false),
    serverInfo: server.info,
    instructions: server.instructions,
  });
};

const listTools: Handler = ({ server, apps, cached }) =>
  cached({ tools: server.tools.map((tool) => toolEntry(tool, apps)) });

/** A tool's result as the client gets it: a form to fill, a task to follow, or the result. */
function toolAnswer(call: McpCall, name: string, result: unknown): McpReply {
  const { server, forms, tasks, answer } = call;
  if (result instanceof NeedsInput) {
    if (!forms) throw new Error(`${name} asked for a form the client cannot show.`);
    return answer({ resultType: "input_required", inputRequests: formRequests(result.forms) });
  }
  if (result instanceof StartedTask) {
    if (!tasks) throw new Error(`${name} started a task the client does not follow.`);
    return answer({ resultType: "task", ...taskEntry(server, result.task) });
  }
  return answer(toolResult(server, result));
}

const callTool: Handler = (call) => {
  const { id, given, server, forms, tasks, apps, answer } = call;
  const name = text(given.name);
  if (!server.tools.some((each) => each.name === name)) {
    return failure(id, -32602, `There is no tool called ${name || "(none)"}.`, 400);
  }
  const context: McpCallContext = {
    forms,
    tasks,
    apps,
    answers: forms ? answersOf(given.inputResponses) : {},
  };
  return unlessSaid(
    async () => toolAnswer(call, name, await server.call(name, objectOr(given.arguments), context)),
    (caught) => answer({ content: [{ type: "text", text: caught.message }], isError: true }),
  );
};

/** The three tasks methods, once the client follows tasks. */
async function runTask(call: McpCall, tasks: NonNullable<McpServer["tasks"]>): Promise<McpReply> {
  const { id, method, given, server, forms, apps, answer } = call;
  const taskId = text(given.taskId);
  if (method === "tasks/update") {
    await tasks.update(taskId, answersOf(given.inputResponses));
    return answer({});
  }
  if (method === "tasks/cancel") {
    await tasks.cancel(taskId);
    return answer({});
  }
  const task = await tasks.get(taskId, { forms, tasks: call.tasks, apps, answers: {} });
  if (!task) return notFound(id, "task", taskId);
  return answer(taskEntry(server, task));
}

const task: Handler = (call) => {
  const { id, method, server } = call;
  if (!server.tasks) return null;
  if (!call.tasks) {
    return failure(id, -32021, `Say you follow tasks (${TASKS_EXTENSION}) to use ${method}.`, 400);
  }
  const tasks = server.tasks;
  return unlessSaid(
    () => runTask(call, tasks),
    (caught) => failure(id, -32602, caught.message, 400),
  );
};

/** The resources every caller has: MCP Apps pages and skill files. */
const fixedResources = (server: McpServer): McpResource[] => [
  ...server.apps,
  ...server.skills.flatMap((skill) => skill.files),
];

const listResources: Handler = async ({ server, modern, answer }) => {
  const data = server.data ? await server.data.list() : [];
  const listed = { resources: [...fixedResources(server), ...data].map(resourceEntry) };
  return answer(modern ? { ...listed, ...(data.length ? NO_CACHE : LIST_CACHE) } : listed);
};

const listTemplates: Handler = ({ server, cached }) =>
  cached({ resourceTemplates: server.data?.templates ?? [] });

/** Team data at a uri, or null when there is none for this caller. */
async function readData(server: McpServer, uri: string): Promise<McpResource | null> {
  if (!server.data) return null;
  try {
    return await server.data.read(uri);
  } catch (caught) {
    if (!(caught instanceof ToolSaid)) throw caught;
    return null;
  }
}

const readResource: Handler = async ({ id, given, server, modern, answer, cached }) => {
  const uri = text(given.uri);
  const found = fixedResources(server).find((resource) => resource.uri === uri);
  if (found) {
    return cached({
      contents: [
        {
          uri: found.uri,
          mimeType: found.mimeType,
          text: found.text,
          ...(found._meta ? { _meta: found._meta } : {}),
        },
      ],
    });
  }
  const read = await readData(server, uri);
  if (!read) return notFound(id, "resource at", uri, { uri });
  const contents = { contents: [{ uri: read.uri, mimeType: read.mimeType, text: read.text }] };
  return answer(modern ? { ...contents, ...NO_CACHE } : contents);
};

const listPrompts: Handler = ({ server, cached }) =>
  cached({
    prompts: (server.prompts ?? []).map((prompt) => ({
      name: prompt.name,
      title: prompt.title,
      description: prompt.description,
      ...(prompt.arguments ? { arguments: prompt.arguments } : {}),
      ...(prompt.icons ? { icons: prompt.icons } : {}),
    })),
  });

/** The string values of an object, trimmed, without empty ones. */
function trimmedStrings(value: unknown): Record<string, string> {
  const strings: Record<string, string> = {};
  for (const [key, each] of Object.entries(objectOr(value))) {
    if (typeof each === "string" && each.trim()) strings[key] = each.trim();
  }
  return strings;
}

const getPrompt: Handler = ({ id, given, server, answer }) => {
  const name = text(given.name);
  const prompt = (server.prompts ?? []).find((each) => each.name === name);
  if (!prompt) return failure(id, -32602, `There is no prompt called ${name || "(none)"}.`, 400);
  const args = trimmedStrings(given.arguments);
  const missing = (prompt.arguments ?? []).find((each) => each.required && !args[each.name]);
  if (missing) return failure(id, -32602, `${missing.name} is needed for ${name}.`, 400);
  return answer({
    description: prompt.description,
    messages: [{ role: "user", content: { type: "text", text: prompt.text(args) } }],
  });
};

/** What completion/complete asks about: a prompt or a resource template, or null. */
export function completionTarget(ref: Record<string, unknown>): Parameters<McpComplete>[0] | null {
  if (ref.type === "ref/prompt" && typeof ref.name === "string") {
    return { type: "ref/prompt", name: ref.name };
  }
  if (ref.type === "ref/resource" && typeof ref.uri === "string") {
    return { type: "ref/resource", uri: ref.uri };
  }
  return null;
}

/** The arguments the client already filled in, as strings. */
export function knownArguments(context: unknown): Record<string, string> {
  const filled = isObject(context) ? objectOr(context.arguments) : {};
  const known: Record<string, string> = {};
  for (const [key, each] of Object.entries(filled)) if (typeof each === "string") known[key] = each;
  return known;
}

const complete: Handler = async ({ id, given, server, answer }) => {
  if (!server.complete) return null;
  const argument = objectOr(given.argument);
  const name = text(argument.name);
  const target = completionTarget(objectOr(given.ref));
  if (!target || !name) return failure(id, -32602, "Send ref and argument.name.", 400);
  const values = await server.complete(
    target,
    { name, value: text(argument.value) },
    knownArguments(given.context),
  );
  return answer({
    completion: {
      values: values.slice(0, 100),
      total: values.length,
      hasMore: values.length > 100,
    },
  });
};

const listEvents: Handler = ({ server, modern, answer }) => {
  if (!server.events || !modern) return null;
  return answer({
    events: server.events.types.map((type) => ({ ...type, delivery: ["poll"] })),
  });
};

/** How many events one poll may return: what the client asked for, from 1 to 100, or 50. */
export function pollSize(maxEvents: unknown): number {
  return typeof maxEvents === "number" && maxEvents >= 1
    ? Math.min(100, Math.floor(maxEvents))
    : 50;
}

/** The oldest event age the client wants, or null for any. */
export const maxAge = (value: unknown): number | null =>
  typeof value === "number" && value > 0 ? value : null;

async function poll(
  call: McpCall,
  events: NonNullable<McpServer["events"]>,
  name: string,
): Promise<McpReply> {
  const { id, given, answer } = call;
  try {
    const polled = await events.poll({
      name,
      args: objectOr(given.arguments),
      cursor: typeof given.cursor === "string" ? given.cursor : null,
      maxAgeMs: maxAge(given.maxAgeMs),
      most: pollSize(given.maxEvents),
    });
    return answer({ ...polled, nextPollMs: EVENT_POLL_MS });
  } catch (caught) {
    if (caught instanceof EventRefused) return failure(id, caught.code, caught.message, 400);
    throw caught;
  }
}

const pollEvents: Handler = (call) => {
  const { id, given, server, modern } = call;
  if (!server.events || !modern) return null;
  const name = text(given.name);
  if (!server.events.types.some((type) => type.name === name)) {
    return failure(id, -32023, "NotFound", 400, { kind: "event", name });
  }
  return poll(call, server.events, name);
};

// Every event here is offered by polling only, which needs no stream or callback.
const streamEvents: Handler = ({ id, server, modern }) =>
  !server.events || !modern
    ? null
    : failure(id, -32026, "Unsupported", 400, { feature: "delivery", reason: "poll only" });

const listSkills: Handler = async ({ server, cached }) =>
  cached({ skills: await Promise.all(server.skills.map(skillEntry)) });

const getSkill: Handler = async ({ id, given, server, cached }) => {
  const uri = text(given.uri);
  const skill = server.skills.find((each) => `skill://${each.name}/SKILL.md` === uri);
  if (!skill) return notFound(id, "skill at", uri);
  return cached({ skill: await skillEntry(skill) });
};

/** Every method this server can answer, by name. */
export const METHODS = new Map<string, Handler>([
  ["server/discover", discover],
  ["initialize", initialize],
  ["ping", ({ answer }) => answer({})],
  ["tools/list", listTools],
  ["tools/call", callTool],
  ["tasks/get", task],
  ["tasks/update", task],
  ["tasks/cancel", task],
  ["resources/list", listResources],
  ["resources/templates/list", listTemplates],
  ["resources/read", readResource],
  ["prompts/list", listPrompts],
  ["prompts/get", getPrompt],
  ["completion/complete", complete],
  ["events/list", listEvents],
  ["events/poll", pollEvents],
  ["events/stream", streamEvents],
  ["events/subscribe", streamEvents],
  ["events/unsubscribe", streamEvents],
  ["skills/list", listSkills],
  ["skills/get", getSkill],
]);
