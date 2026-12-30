/**
 * The dashboard's MCP server on the official SDK (@modelcontextprotocol/server). The SDK
 * speaks the protocol: the 2026-07-28 revision, where every request carries its version and
 * client capabilities, and the 2025 handshake for older clients. This file hands it our
 * server, built fresh for each request from the config in types.ts.
 *
 * Tools, prompts and completion are served from our own tables with their JSON Schemas as
 * they are; MCP Apps pages and team data are resources; Tasks, Events and Skills are the
 * SDK's extensions over our own stores (sdkExtensions.ts).
 */

import {
  McpServer as SdkServer,
  ProtocolError,
  ProtocolErrorCode,
  ResourceNotFoundError,
  ResourceTemplate,
  type ServerContext,
  type ServerExtension,
  type Tool,
  createMcpHandler,
} from "@modelcontextprotocol/server";
import {
  LIST_CACHE,
  NO_CACHE,
  answersOf,
  clientCapabilities,
  followsTasks,
  formRequests,
  isObject,
  showsApps,
  showsForms,
  taskEntry,
  toolEntry,
  toolResult,
} from "./entries";
import { eventsExtension, skillsExtension, tasksExtension } from "./sdkExtensions";
import {
  APPS_EXTENSION,
  APP_MIME_TYPE,
  type McpCallContext,
  type McpServer,
  NeedsInput,
  StartedTask,
  ToolSaid,
} from "./types";

type Era = "legacy" | "modern";

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const objectOr = (value: unknown): Record<string, unknown> => (isObject(value) ? value : {});
const invalid = (message: string, data?: Record<string, unknown>) =>
  new ProtocolError(ProtocolErrorCode.InvalidParams, message, data);

/** What this caller's client can do, for a tool to decide how to answer. */
function callContext(
  server: McpServer,
  era: Era,
  ctx: ServerContext,
  given: unknown,
): McpCallContext {
  const can = clientCapabilities(ctx);
  const modern = era === "modern";
  // Forms and tasks need a 2026-07-28 client. Older clients name their MCP Apps support once,
  // in initialize, and each request here is served afresh, so they are always offered the
  // pages; a client that cannot show one ignores `_meta.ui` and reads the text.
  const forms = modern && showsForms(can);
  return {
    forms,
    tasks: modern && Boolean(server.tasks) && followsTasks(can),
    apps: modern ? showsApps(can) : true,
    answers: forms ? answersOf(ctx.mcpReq.inputResponses ?? given) : {},
  };
}

function serveTools(mcp: SdkServer, server: McpServer, era: Era) {
  mcp.server.setRequestHandler("tools/list", (_request, ctx) => ({
    tools: server.tools.map(
      (tool) =>
        toolEntry(tool, era === "modern" ? showsApps(clientCapabilities(ctx)) : true) as Tool,
    ),
  }));
  mcp.server.setRequestHandler("tools/call", async (request, ctx) => {
    const name = request.params.name;
    if (!server.tools.some((each) => each.name === name)) {
      throw invalid(`There is no tool called ${name || "(none)"}.`);
    }
    const params = request.params as Record<string, unknown>;
    const context = callContext(server, era, ctx, params.inputResponses);
    let result: unknown;
    try {
      result = await server.call(name, objectOr(request.params.arguments), context);
    } catch (caught) {
      if (!(caught instanceof ToolSaid)) throw caught;
      return { content: [{ type: "text", text: caught.message }], isError: true };
    }
    if (result instanceof NeedsInput) {
      if (!context.forms) throw new Error(`${name} asked for a form the client cannot show.`);
      return { resultType: "input_required", inputRequests: formRequests(result.forms) } as never;
    }
    if (result instanceof StartedTask) {
      if (!context.tasks) throw new Error(`${name} started a task the client does not follow.`);
      return { resultType: "task", ...taskEntry(server, result.task) } as never;
    }
    return toolResult(server, result);
  });
}

/** The string values of an object, trimmed, without empty ones. */
function trimmedStrings(value: unknown): Record<string, string> {
  const strings: Record<string, string> = {};
  for (const [key, each] of Object.entries(objectOr(value))) {
    if (typeof each === "string" && each.trim()) strings[key] = each.trim();
  }
  return strings;
}

function servePrompts(mcp: SdkServer, server: McpServer) {
  const prompts = server.prompts ?? [];
  mcp.server.setRequestHandler("prompts/list", () => ({
    prompts: prompts.map((prompt) => ({
      name: prompt.name,
      title: prompt.title,
      description: prompt.description,
      ...(prompt.arguments ? { arguments: prompt.arguments } : {}),
      ...(prompt.icons ? { icons: prompt.icons } : {}),
    })),
  }));
  mcp.server.setRequestHandler("prompts/get", (request) => {
    const name = request.params.name;
    const prompt = prompts.find((each) => each.name === name);
    if (!prompt) throw invalid(`There is no prompt called ${name || "(none)"}.`);
    const args = trimmedStrings(request.params.arguments);
    const missing = (prompt.arguments ?? []).find((each) => each.required && !args[each.name]);
    if (missing) throw invalid(`${missing.name} is needed for ${name}.`);
    return {
      description: prompt.description,
      messages: [{ role: "user", content: { type: "text", text: prompt.text(args) } }],
    };
  });
}

function serveCompletion(mcp: SdkServer, complete: NonNullable<McpServer["complete"]>) {
  mcp.server.setRequestHandler("completion/complete", async (request) => {
    const { ref, argument, context } = request.params;
    const target =
      ref.type === "ref/prompt"
        ? { type: "ref/prompt" as const, name: ref.name }
        : { type: "ref/resource" as const, uri: ref.uri };
    const known: Record<string, string> = {};
    for (const [key, each] of Object.entries(objectOr(context?.arguments))) {
      if (typeof each === "string") known[key] = each;
    }
    const values = await complete(
      target,
      { name: argument.name, value: text(argument.value) },
      known,
    );
    return {
      completion: {
        values: values.slice(0, 100),
        total: values.length,
        hasMore: values.length > 100,
      },
    };
  });
}

/** MCP Apps pages, which every caller has, and the team's data, read afresh each time. */
function serveResources(mcp: SdkServer, server: McpServer) {
  for (const page of server.apps) {
    mcp.registerResource(
      page.name,
      page.uri,
      {
        ...(page.title ? { title: page.title } : {}),
        ...(page.description ? { description: page.description } : {}),
        mimeType: page.mimeType,
        cacheHint: LIST_CACHE,
      },
      (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: page.mimeType,
            text: page.text,
            ...(page._meta ? { _meta: page._meta } : {}),
          },
        ],
      }),
    );
  }
  const data = server.data;
  if (!data) return;
  data.templates.forEach((template, index) => {
    const { uriTemplate, name, ...metadata } = template;
    // One listing for all of them: the first template lists the team's entries.
    const list = index === 0 ? async () => ({ resources: await data.list() }) : undefined;
    mcp.registerResource(
      name,
      new ResourceTemplate(uriTemplate, { list }),
      { ...metadata, cacheHint: NO_CACHE },
      async (uri) => {
        let found = null;
        try {
          found = await data.read(uri.href);
        } catch (caught) {
          if (!(caught instanceof ToolSaid)) throw caught;
        }
        if (!found) throw new ResourceNotFoundError(uri.href);
        return { contents: [{ uri: found.uri, mimeType: found.mimeType, text: found.text }] };
      },
    );
  });
}

/** Our server as an SDK server, for one request. */
export async function sdkServer(server: McpServer, era: Era): Promise<SdkServer> {
  const extensions: ServerExtension[] = [];
  if (server.skills.length > 0) extensions.push(await skillsExtension(server.skills));
  // Tasks and events as 2026-07-28 has them. Older clients knew an earlier, different kind
  // of tasks, so the 2025 handshake offers neither.
  if (era === "modern" && server.tasks) extensions.push(tasksExtension(server, server.tasks));
  if (era === "modern" && server.events) extensions.push(eventsExtension(server.events));
  const mcp = new SdkServer(server.info, {
    instructions: server.instructions,
    capabilities: {
      tools: { listChanged: false },
      resources: { subscribe: false, listChanged: false },
      ...(server.prompts?.length ? { prompts: { listChanged: false } } : {}),
      ...(server.complete ? { completions: {} } : {}),
      extensions: { [APPS_EXTENSION]: { mimeTypes: [APP_MIME_TYPE] } },
    },
    cacheHints: {
      "tools/list": LIST_CACHE,
      "prompts/list": LIST_CACHE,
      "resources/templates/list": LIST_CACHE,
      "resources/list": server.data ? NO_CACHE : LIST_CACHE,
      "server/discover": LIST_CACHE,
    },
    extensions,
  });
  serveTools(mcp, server, era);
  if (server.prompts?.length) servePrompts(mcp, server);
  if (server.complete) serveCompletion(mcp, server.complete);
  serveResources(mcp, server);
  return mcp;
}

/**
 * Answers one POST /mcp. The body was read and checked already (size, JSON, the team's
 * access), so it is passed in parsed.
 */
export function serveMcp(request: Request, body: unknown, server: McpServer): Promise<Response> {
  const handler = createMcpHandler(({ era }) => sdkServer(server, era));
  return handler.fetch(request, { parsedBody: body });
}
