/**
 * The dashboard's MCP server protocol, over Streamable HTTP, without a stream: each POST
 * carries one JSON-RPC message and gets one JSON answer, which fits a Convex HTTP action.
 *
 * It speaks the 2026-07-28 revision, where every request carries its own protocol version
 * and client capabilities in `_meta` and there is no handshake, and it still answers
 * older clients that start with `initialize` (2025-11-25 and before). Three extensions are
 * offered: MCP Apps (a tool can show a small page in the chat), Skills (instructions an
 * agent can load, as `skill://` resources), Tasks (a long job the chat app follows) and
 * Events (things that happened, which the chat app polls for).
 *
 * A tool can also ask the person something in the middle (elicitation): it answers
 * `input_required` with a form, and the chat app shows it and calls again with the
 * answers. That needs a 2026-07-28 client that can show forms; others go without.
 */

import {
  MODERN_VERSIONS,
  LEGACY_VERSIONS,
  TASKS_EXTENSION,
  META_VERSION,
  META_CAPABILITIES,
  META_SERVER_INFO,
  NeedsInput,
  StartedTask,
  type McpComplete,
  EventRefused,
  type McpResource,
  type McpServer,
  ToolSaid,
  type McpReply,
} from "./mcp/types";
import {
  type Message,
  type Params,
  LIST_CACHE,
  EVENT_POLL_MS,
  NO_CACHE,
  isObject,
  failure,
  header,
  toolEntry,
  resourceEntry,
  skillEntry,
  showsApps,
  showsForms,
  followsTasks,
  capabilities,
  formRequests,
  answersOf,
  toolResult,
  taskEntry,
} from "./mcp/protocol";

/**
 * The answer to one JSON-RPC message, with the HTTP status to send it with. A body of
 * null is a notification, answered with a bare 202.
 */
export async function handleMcp(
  message: unknown,
  headers: Headers,
  server: McpServer,
): Promise<McpReply> {
  if (!isObject(message)) {
    return failure(null, -32600, "Send one JSON-RPC message as a JSON object.", 400);
  }
  const { id, method, params } = message as Message;
  if (typeof method !== "string") return failure(id, -32600, "The message has no method.", 400);
  const given: Params = isObject(params) ? params : {};
  const meta = isObject(given._meta) ? given._meta : {};
  const asked = typeof meta[META_VERSION] === "string" ? (meta[META_VERSION] as string) : null;
  const modern = asked !== null;

  // A notification (no id) needs no answer: initialized, cancelled and the like.
  if (id === undefined || id === null) return { status: 202, body: null };

  if (modern) {
    if (!MODERN_VERSIONS.includes(asked)) {
      return failure(id, -32022, "Unsupported protocol version", 400, {
        supported: [...MODERN_VERSIONS, ...LEGACY_VERSIONS],
        requested: asked,
      });
    }
    // 2026-07-28 clients repeat the version and method in headers, for proxies.
    const version = header(headers, "mcp-protocol-version");
    const sentMethod = header(headers, "mcp-method");
    if ((version !== null && version !== asked) || (sentMethod !== null && sentMethod !== method)) {
      return failure(
        id,
        -32020,
        "Header mismatch: MCP-Protocol-Version and Mcp-Method must match the body.",
        400,
      );
    }
    if (!isObject(meta[META_CAPABILITIES])) {
      return failure(id, -32602, `Every request needs _meta["${META_CAPABILITIES}"].`, 400);
    }
  } else if (method !== "initialize" && method !== "ping") {
    // An older client, after initialize. It names its version in this header.
    const version = header(headers, "mcp-protocol-version");
    if (version !== null && !LEGACY_VERSIONS.includes(version)) {
      return failure(id, -32022, "Unsupported protocol version", 400, {
        supported: [...MODERN_VERSIONS, ...LEGACY_VERSIONS],
        requested: version,
      });
    }
  }

  // Older clients name their MCP Apps support once, in initialize, and the server keeps no
  // session to remember it, so they are always offered the pages; a client that cannot
  // show one ignores `_meta.ui` and reads the text.
  const apps = modern ? showsApps(meta[META_CAPABILITIES]) : true;
  // Forms and tasks need a 2026-07-28 client: older ones would need a held-open stream.
  const forms = modern && showsForms(meta[META_CAPABILITIES]);
  const tasks = modern && Boolean(server.tasks) && followsTasks(meta[META_CAPABILITIES]);
  const answer = (result: Record<string, unknown>): McpReply => ({
    status: 200,
    body: {
      jsonrpc: "2.0",
      id,
      result: modern
        ? { resultType: "complete", ...result, _meta: { [META_SERVER_INFO]: server.info } }
        : result,
    },
  });
  const cached = (result: Record<string, unknown>) =>
    answer(modern ? { ...result, ...LIST_CACHE } : result);

  switch (method) {
    case "server/discover":
      return answer({
        supportedVersions: MODERN_VERSIONS,
        capabilities: capabilities(server, true),
        instructions: server.instructions,
        ...LIST_CACHE,
      });
    case "initialize": {
      const wanted = typeof given.protocolVersion === "string" ? given.protocolVersion : "";
      return answer({
        protocolVersion: LEGACY_VERSIONS.includes(wanted) ? wanted : LEGACY_VERSIONS[0],
        capabilities: capabilities(server, false),
        serverInfo: server.info,
        instructions: server.instructions,
      });
    }
    case "ping":
      return answer({});
    case "tools/list":
      return cached({ tools: server.tools.map((tool) => toolEntry(tool, apps)) });
    case "tools/call": {
      const name = typeof given.name === "string" ? given.name : "";
      const tool = server.tools.find((each) => each.name === name);
      if (!tool) return failure(id, -32602, `There is no tool called ${name || "(none)"}.`, 400);
      const args = isObject(given.arguments) ? given.arguments : {};
      const context = { forms, tasks, apps, answers: forms ? answersOf(given.inputResponses) : {} };
      try {
        const result = await server.call(name, args, context);
        if (result instanceof NeedsInput) {
          if (!forms) throw new Error(`${name} asked for a form the client cannot show.`);
          return answer({
            resultType: "input_required",
            inputRequests: formRequests(result.forms),
          });
        }
        if (result instanceof StartedTask) {
          if (!tasks) throw new Error(`${name} started a task the client does not follow.`);
          return answer({ resultType: "task", ...taskEntry(server, result.task) });
        }
        return answer(toolResult(server, result));
      } catch (caught) {
        if (!(caught instanceof ToolSaid)) throw caught;
        return answer({ content: [{ type: "text", text: caught.message }], isError: true });
      }
    }
    case "tasks/get":
    case "tasks/update":
    case "tasks/cancel": {
      if (!server.tasks) break;
      if (!tasks) {
        return failure(
          id,
          -32021,
          `Say you follow tasks (${TASKS_EXTENSION}) to use ${method}.`,
          400,
        );
      }
      const taskId = typeof given.taskId === "string" ? given.taskId : "";
      try {
        if (method === "tasks/update") {
          await server.tasks.update(taskId, answersOf(given.inputResponses));
          return answer({});
        }
        if (method === "tasks/cancel") {
          await server.tasks.cancel(taskId);
          return answer({});
        }
        const task = await server.tasks.get(taskId, {
          forms,
          tasks,
          apps,
          answers: {},
        });
        if (!task) return failure(id, -32602, `There is no task ${taskId || "(none)"}.`, 400);
        return answer(taskEntry(server, task));
      } catch (caught) {
        if (!(caught instanceof ToolSaid)) throw caught;
        return failure(id, -32602, caught.message, 400);
      }
    }
    case "resources/list": {
      const fixed = [...server.apps, ...server.skills.flatMap((skill) => skill.files)];
      const data = server.data ? await server.data.list() : [];
      const listed = { resources: [...fixed, ...data].map(resourceEntry) };
      return answer(modern ? { ...listed, ...(data.length ? NO_CACHE : LIST_CACHE) } : listed);
    }
    case "resources/templates/list":
      return cached({ resourceTemplates: server.data?.templates ?? [] });
    case "resources/read": {
      const uri = typeof given.uri === "string" ? given.uri : "";
      const found = [...server.apps, ...server.skills.flatMap((skill) => skill.files)].find(
        (resource) => resource.uri === uri,
      );
      if (!found) {
        let read: McpResource | null = null;
        try {
          read = server.data ? await server.data.read(uri) : null;
        } catch (caught) {
          if (!(caught instanceof ToolSaid)) throw caught;
        }
        if (!read) {
          return failure(id, -32602, `There is no resource at ${uri || "(none)"}.`, 400, { uri });
        }
        const contents = {
          contents: [{ uri: read.uri, mimeType: read.mimeType, text: read.text }],
        };
        return answer(modern ? { ...contents, ...NO_CACHE } : contents);
      }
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
    case "prompts/list":
      return cached({
        prompts: (server.prompts ?? []).map((prompt) => ({
          name: prompt.name,
          title: prompt.title,
          description: prompt.description,
          ...(prompt.arguments ? { arguments: prompt.arguments } : {}),
          ...(prompt.icons ? { icons: prompt.icons } : {}),
        })),
      });
    case "prompts/get": {
      const name = typeof given.name === "string" ? given.name : "";
      const prompt = (server.prompts ?? []).find((each) => each.name === name);
      if (!prompt)
        return failure(id, -32602, `There is no prompt called ${name || "(none)"}.`, 400);
      const sent = isObject(given.arguments) ? given.arguments : {};
      const args: Record<string, string> = {};
      for (const [key, value] of Object.entries(sent)) {
        if (typeof value === "string" && value.trim()) args[key] = value.trim();
      }
      const missing = (prompt.arguments ?? []).find((each) => each.required && !args[each.name]);
      if (missing) return failure(id, -32602, `${missing.name} is needed for ${name}.`, 400);
      return answer({
        description: prompt.description,
        messages: [{ role: "user", content: { type: "text", text: prompt.text(args) } }],
      });
    }
    case "completion/complete": {
      if (!server.complete) break;
      const ref = isObject(given.ref) ? given.ref : {};
      const argument = isObject(given.argument) ? given.argument : {};
      const name = typeof argument.name === "string" ? argument.name : "";
      const value = typeof argument.value === "string" ? argument.value : "";
      const context =
        isObject(given.context) && isObject(given.context.arguments) ? given.context.arguments : {};
      const known: Record<string, string> = {};
      for (const [key, each] of Object.entries(context))
        if (typeof each === "string") known[key] = each;
      let target: Parameters<McpComplete>[0] | null = null;
      if (ref.type === "ref/prompt" && typeof ref.name === "string") {
        target = { type: "ref/prompt", name: ref.name };
      } else if (ref.type === "ref/resource" && typeof ref.uri === "string") {
        target = { type: "ref/resource", uri: ref.uri };
      }
      if (!target || !name) return failure(id, -32602, "Send ref and argument.name.", 400);
      const values = await server.complete(target, { name, value }, known);
      return answer({
        completion: {
          values: values.slice(0, 100),
          total: values.length,
          hasMore: values.length > 100,
        },
      });
    }
    case "events/list":
      if (!server.events || !modern) break;
      return answer({
        events: server.events.types.map((type) => ({ ...type, delivery: ["poll"] })),
      });
    case "events/poll": {
      if (!server.events || !modern) break;
      const name = typeof given.name === "string" ? given.name : "";
      if (!server.events.types.some((type) => type.name === name)) {
        return failure(id, -32023, "NotFound", 400, { kind: "event", name });
      }
      const most =
        typeof given.maxEvents === "number" && given.maxEvents >= 1
          ? Math.min(100, Math.floor(given.maxEvents))
          : 50;
      try {
        const polled = await server.events.poll({
          name,
          args: isObject(given.arguments) ? given.arguments : {},
          cursor: typeof given.cursor === "string" ? given.cursor : null,
          maxAgeMs:
            typeof given.maxAgeMs === "number" && given.maxAgeMs > 0 ? given.maxAgeMs : null,
          most,
        });
        return answer({ ...polled, nextPollMs: EVENT_POLL_MS });
      } catch (caught) {
        if (caught instanceof EventRefused) return failure(id, caught.code, caught.message, 400);
        throw caught;
      }
    }
    case "events/stream":
    case "events/subscribe":
    case "events/unsubscribe":
      if (!server.events || !modern) break;
      // Every event here is offered by polling only, which needs no stream or callback.
      return failure(id, -32026, "Unsupported", 400, { feature: "delivery", reason: "poll only" });
    case "skills/list":
      return cached({ skills: await Promise.all(server.skills.map(skillEntry)) });
    case "skills/get": {
      const uri = typeof given.uri === "string" ? given.uri : "";
      const skill = server.skills.find((each) => `skill://${each.name}/SKILL.md` === uri);
      if (!skill) return failure(id, -32602, `There is no skill at ${uri || "(none)"}.`, 400);
      return cached({ skill: await skillEntry(skill) });
    }
  }
  // 404 tells a 2026-07-28 client this is a modern server that lacks the method.
  return failure(id, -32601, `This server does not do ${method}.`, modern ? 404 : 200);
}
