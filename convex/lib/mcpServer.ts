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
  META_VERSION,
  META_CAPABILITIES,
  META_SERVER_INFO,
  type McpServer,
  type McpReply,
} from "./mcp/types";
import {
  type Message,
  type Params,
  LIST_CACHE,
  isObject,
  failure,
  header,
  showsApps,
  showsForms,
  followsTasks,
} from "./mcp/protocol";
import { METHODS, type McpCall } from "./mcp/methods";

const unsupported = (id: unknown, requested: string) =>
  failure(id, -32022, "Unsupported protocol version", 400, {
    supported: [...MODERN_VERSIONS, ...LEGACY_VERSIONS],
    requested,
  });

/** Why a 2026-07-28 request cannot be answered, or null when it can. */
function modernProblem(
  id: unknown,
  method: string,
  asked: string,
  meta: Params,
  headers: Headers,
): McpReply | null {
  if (!MODERN_VERSIONS.includes(asked)) return unsupported(id, asked);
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
  return null;
}

/** Why an older client's request cannot be answered, or null when it can. */
function legacyProblem(id: unknown, method: string, headers: Headers): McpReply | null {
  if (method === "initialize" || method === "ping") return null;
  // An older client, after initialize. It names its version in this header.
  const version = header(headers, "mcp-protocol-version");
  return version !== null && !LEGACY_VERSIONS.includes(version) ? unsupported(id, version) : null;
}

/** The parsed request, with what the client can do and how to answer it. */
function callOf(
  id: unknown,
  method: string,
  given: Params,
  meta: Params,
  server: McpServer,
): McpCall {
  const modern = typeof meta[META_VERSION] === "string";
  const clientCan = meta[META_CAPABILITIES];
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
  return {
    id,
    method,
    given,
    modern,
    server,
    // Older clients name their MCP Apps support once, in initialize, and the server keeps
    // no session to remember it, so they are always offered the pages; a client that
    // cannot show one ignores `_meta.ui` and reads the text.
    apps: modern ? showsApps(clientCan) : true,
    // Forms and tasks need a 2026-07-28 client: older ones would need a held-open stream.
    forms: modern && showsForms(clientCan),
    tasks: modern && Boolean(server.tasks) && followsTasks(clientCan),
    answer,
    cached: (result) => answer(modern ? { ...result, ...LIST_CACHE } : result),
  };
}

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

  // A notification (no id) needs no answer: initialized, cancelled and the like.
  if (id === undefined || id === null) return { status: 202, body: null };

  const problem =
    asked !== null
      ? modernProblem(id, method, asked, meta, headers)
      : legacyProblem(id, method, headers);
  if (problem) return problem;

  const handler = METHODS.get(method);
  const reply = handler ? await handler(callOf(id, method, given, meta, server)) : null;
  // 404 tells a 2026-07-28 client this is a modern server that lacks the method.
  return (
    reply ?? failure(id, -32601, `This server does not do ${method}.`, asked !== null ? 404 : 200)
  );
}
