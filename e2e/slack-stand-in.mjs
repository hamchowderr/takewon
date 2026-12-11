// A stand-in for Slack's Web API, for the browser tests and local runs.
// Its constants match e2e/slack-shared.ts. Any bot token
// that starts with "xoxb-stand-in-" is a workspace of its own (so each test run gets a
// fresh one); it answers the calls the dashboard and the agent make, and keeps what was
// posted so a test can read it back. Nothing here is used by the product.
//
//   GET  /stand-in/posted          messages the bot posted, oldest first
//   GET  /stand-in/joined          the channels the bot joined
//   POST /stand-in/users           {id, email, name} a Slack user users.info will know
//   POST /stand-in/reset           forget posted messages
import { pathToFileURL } from "node:url";
import { routeServer } from "./stand-in-http.mjs";

export const SLACK_PORT = 8768;
export const SLACK_API = `http://127.0.0.1:${SLACK_PORT}/api/`;
export const TOKEN_PREFIX = "xoxb-stand-in-";
export const BOT_USER = "U0AGENTBOT";
export const WORKSPACE_NAME = "Salt House";

/** The workspace a stand-in token belongs to. */
export function teamOfToken(token) {
  return `T${token
    .slice(TOKEN_PREFIX.length)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")}`;
}

// The bot itself, as Slack knows it: no email address, so the dashboard never matches it.
const users = new Map([[BOT_USER, { email: null, name: "takewon", bot: true }]]);
let posted = [];
// The channels the workspace has, and the ones the bot was asked to join.
const CHANNELS = [
  { id: "C0VIDEOTEAM", name: "video-team", is_private: false },
  { id: "C0GENERAL", name: "general", is_private: false },
  { id: "G0CLIENTX", name: "client-x", is_private: true },
];
const joined = new Set();
let ts = 1_700_000_000;

/** A Web API call's parameters, sent as JSON or as a form. */
function readParams(request) {
  return new Promise((resolve) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      if (!body) return resolve({});
      if ((request.headers["content-type"] ?? "").includes("json")) {
        try {
          return resolve(JSON.parse(body));
        } catch {
          return resolve({});
        }
      }
      resolve(Object.fromEntries(new URLSearchParams(body)));
    });
  });
}

const nextTs = () => `${++ts}.000100`;

/** A Slack user as users.info gives it. */
function userInfo(id, user, team) {
  return {
    id,
    team_id: team,
    name: user.name,
    real_name: user.name,
    is_bot: Boolean(user.bot),
    deleted: false,
    profile: {
      ...(user.email ? { email: user.email } : {}),
      real_name: user.name,
      display_name: user.name,
    },
  };
}

/** Posts a message (or one only `params.user` sees) and keeps it for the tests. */
function post(name, params) {
  const message = {
    method: name,
    channel: params.channel,
    user: params.user ?? null,
    thread_ts: params.thread_ts ?? null,
    text: params.text ?? "",
    markdown_text: params.markdown_text ?? null,
    blocks: params.blocks ?? null,
    ts: nextTs(),
  };
  posted.push(message);
  return { ok: true, channel: params.channel, ts: message.ts, message };
}

const noMessages = () => ({ ok: true, messages: [], has_more: false });

/** The Web API methods the dashboard and the agent call: (params, team) => answer. */
const METHODS = {
  "auth.test": (_, team) => ({
    ok: true,
    team_id: team,
    team: WORKSPACE_NAME,
    user_id: BOT_USER,
    user: "agent",
    bot_id: "B0AGENTBOT",
  }),
  "users.info"(params, team) {
    const user = users.get(params.user);
    return user
      ? { ok: true, user: userInfo(params.user, user, team) }
      : { ok: false, error: "user_not_found" };
  },
  "chat.postMessage": (params) => post("chat.postMessage", params),
  "chat.postEphemeral": (params) => post("chat.postEphemeral", params),
  "chat.update"(params) {
    const found = posted.find((m) => m.ts === params.ts);
    if (found) {
      found.text = params.text ?? found.text;
      found.markdown_text = params.markdown_text ?? found.markdown_text;
      found.blocks = params.blocks ?? found.blocks;
    }
    return { ok: true, channel: params.channel, ts: params.ts };
  },
  "conversations.replies": noMessages,
  "conversations.history": noMessages,
  "conversations.list": () => ({
    ok: true,
    channels: CHANNELS.map((channel) => ({ ...channel, is_archived: false })),
    response_metadata: { next_cursor: "" },
  }),
  "conversations.join"(params) {
    const channel = CHANNELS.find((one) => one.id === params.channel);
    if (!channel) return { ok: false, error: "channel_not_found" };
    joined.add(channel.id);
    return { ok: true, channel };
  },
  "users.lookupByEmail"(params) {
    const found = [...users].find(([, user]) => user.email && user.email === params.email);
    return found
      ? { ok: true, user: { id: found[0], name: found[1].name } }
      : { ok: false, error: "users_not_found" };
  },
  "conversations.info": (params) => ({
    ok: true,
    channel: { id: params.channel, name: "video-team", is_im: false },
  }),
};

/** Answers one Web API call made with `token`. */
function method(name, params, token) {
  if (!token?.startsWith(TOKEN_PREFIX) || token.length < TOKEN_PREFIX.length + 4) {
    return { ok: false, error: "invalid_auth" };
  }
  // Reactions, typing status and the like: accepted and forgotten.
  if (!Object.hasOwn(METHODS, name)) return { ok: true };
  return METHODS[name](params, teamOfToken(token));
}

/** A call to the Web API, with its token in the header or among its parameters. */
async function apiCall({ request, path }) {
  const params = await readParams(request);
  const header = request.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : params.token;
  return [200, method(path.slice(5), params, token)];
}

const server = routeServer(`http://127.0.0.1:${SLACK_PORT}`, {
  exact: {
    "GET /stand-in/posted": () => [200, posted],
    "GET /stand-in/joined": () => [200, [...joined]],
    async "POST /stand-in/users"({ request }) {
      const user = await readParams(request);
      users.set(user.id, { email: user.email, name: user.name });
      return [200, { ok: true }];
    },
    "POST /stand-in/reset": () => {
      posted = [];
      return [200, { ok: true }];
    },
  },
  families: [[(path) => path.startsWith("/api/"), apiCall]],
  missing: [404, { ok: false, error: "unknown_method" }],
});

// Started as a program; imported (for the constants above) it does nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  server.listen(SLACK_PORT, "127.0.0.1", () => {
    console.log(`Slack stand-in on ${SLACK_API}`);
  });
}
