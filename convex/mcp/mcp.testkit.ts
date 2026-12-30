import { agentToken } from "../agent/agentToken.testkit";
import { addPerson, addTeam, backend } from "../test.setup";

/**
 * Shared setup for the MCP server tests. Not a function module: the dotted name keeps it
 * out of deploys.
 */

export type Backend = ReturnType<typeof backend>;

export async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Maya Ortiz", [team], "owner");
  const member = await addPerson(t, "Theo Banks", [team]);
  const otherTeam = await addTeam(t, "Other Team");
  const other = await addPerson(t, "Someone Else", [otherTeam], "owner");
  const automationId = await t.run(async (ctx) => {
    await ctx.db.insert("toolkitConnections", {
      organizationId: team,
      baseUrl: "https://toolkit.example",
      apiKeyCipher: "x",
      apiKeyHint: "abcd",
      status: "ok",
      buildNumber: null,
      lastCheckedAt: 0,
      lastError: null,
      createdBy: owner.id,
    });
    return ctx.db.insert("automations", {
      organizationId: team,
      name: "Weekly clips",
      enabled: false,
      trigger: { kind: "upload", fileType: "video" },
      nodes: [
        { id: "trim", kind: "step", stepId: "video-trim", input: {}, position: { x: 0, y: 0 } },
        {
          id: "caption",
          kind: "step",
          stepId: "video-caption",
          input: {},
          position: { x: 300, y: 0 },
        },
      ],
      edges: [{ id: "e1", source: "trim", target: "caption" }],
      hookToken: "token",
      nextRunAt: null,
      createdBy: owner.id,
      updatedAt: Date.now(),
    });
  });
  const uploadId = await t.run((ctx) =>
    ctx.db.insert("uploads", {
      organizationId: team,
      key: "teams/x/uploads/episode.mp4",
      fileName: "episode 12.mp4",
      contentType: "video/mp4",
      size: 1000,
      status: "ready",
      createdBy: owner.id,
    }),
  );
  const key = await agentToken(t, owner, team);
  return { t, team, owner, member, otherTeam, other, automationId, uploadId, key };
}

let next = 1;

/**
 * A JSON-RPC answer from its HTTP body: plain JSON, or the one message of a Server-Sent
 * Events stream, which the SDK sends to 2025-era clients.
 */
export async function answerOf(response: Response) {
  const text = await response.text();
  if (!text) return null;
  if (!(response.headers.get("content-type") ?? "").includes("text/event-stream")) {
    return JSON.parse(text);
  }
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .filter(Boolean);
  return data.length ? JSON.parse(data[data.length - 1]) : null;
}

/** The body field each method repeats in the Mcp-Name header. */
const NAMED_BY: Record<string, string> = {
  "tools/call": "name",
  "prompts/get": "name",
  "resources/read": "uri",
  "tasks/get": "taskId",
  "tasks/update": "taskId",
  "tasks/cancel": "taskId",
  "events/poll": "name",
  "events/stream": "name",
  "events/subscribe": "name",
  "events/unsubscribe": "name",
};

/** The headers a 2026-07-28 client repeats from the body, for proxies (SEP-2243). */
function modernHeaders(method: string, params: Record<string, unknown>) {
  const name = params[NAMED_BY[method] ?? ""];
  return {
    "mcp-protocol-version": "2026-07-28",
    "mcp-method": method,
    ...(typeof name === "string" ? { "mcp-name": name } : {}),
  };
}
export async function rpc(t: Backend, key: string | null, method: string, params?: unknown) {
  const response = await t.fetch("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: next++, method, params }),
  });
  return { status: response.status, body: await answerOf(response) };
}

export const MODERN_META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {
    extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } },
  },
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
};

/** A 2026-07-28 request: no handshake, the version and capabilities on every request. */
export async function modern(
  t: Backend,
  key: string,
  method: string,
  params: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  const response = await t.fetch("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${key}`,
      ...modernHeaders(method, params),
      ...headers,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: next++,
      method,
      params: { ...params, _meta: MODERN_META },
    }),
  });
  return { status: response.status, body: await answerOf(response) };
}

export async function call(
  t: Backend,
  key: string,
  name: string,
  args: Record<string, unknown> = {},
) {
  const { body } = await rpc(t, key, "tools/call", { name, arguments: args });
  const result = body.result as { isError: boolean; content: { text: string }[] };
  return {
    isError: result.isError,
    text: result.content[0].text,
    data: JSON.parse(result.isError ? "null" : result.content[0].text),
  };
}

/** A 2026-07-28 request from a client that says what it can do (forms, tasks, the run page). */
export async function asClient(
  t: Backend,
  key: string,
  can: { forms?: boolean; tasks?: boolean; apps?: boolean },
  method: string,
  params: Record<string, unknown> = {},
) {
  const capabilities = {
    ...(can.forms ? { elicitation: { form: {} } } : {}),
    extensions: {
      ...(can.apps
        ? { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } }
        : {}),
      ...(can.tasks ? { "io.modelcontextprotocol/tasks": {} } : {}),
    },
  };
  const response = await t.fetch("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${key}`,
      ...modernHeaders(method, params),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: next++,
      method,
      params: {
        ...params,
        _meta: {
          ...MODERN_META,
          "io.modelcontextprotocol/clientCapabilities": capabilities,
        },
      },
    }),
  });
  return { status: response.status, body: await answerOf(response) };
}
