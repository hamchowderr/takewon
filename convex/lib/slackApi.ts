// The few Slack Web API calls the dashboard makes itself. SLACK_API_URL points them at a
// stand-in Slack in tests and local runs.

export function slackApiBase(): string {
  const base = process.env.SLACK_API_URL || "https://slack.com/api/";
  return base.endsWith("/") ? base : `${base}/`;
}

type SlackReply = { ok: boolean; error?: string; [key: string]: unknown };

async function call(
  method: string,
  token: string,
  params: Record<string, string>,
): Promise<SlackReply | null> {
  try {
    const response = await fetch(`${slackApiBase()}${method}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    return (await response.json()) as SlackReply;
  } catch {
    return null;
  }
}

export type SlackIdentity = { teamId: string; teamName: string; botUserId: string };

/** Who a bot token belongs to, or why Slack refused it. */
export async function whoAmI(
  token: string,
): Promise<
  { ok: true; identity: SlackIdentity } | { ok: false; reason: "refused" | "unreachable" }
> {
  const reply = await call("auth.test", token, {});
  if (!reply) return { ok: false, reason: "unreachable" };
  const teamId = typeof reply.team_id === "string" ? reply.team_id : "";
  const botUserId = typeof reply.user_id === "string" ? reply.user_id : "";
  if (!reply.ok || !teamId || !botUserId) return { ok: false, reason: "refused" };
  return {
    ok: true,
    identity: { teamId, teamName: typeof reply.team === "string" ? reply.team : teamId, botUserId },
  };
}

/** A Slack user's email address, when the app may read it and they are a real person. */
export async function emailOf(token: string, slackUserId: string): Promise<string | null> {
  const reply = await call("users.info", token, { user: slackUserId });
  const user = reply?.ok ? (reply.user as Record<string, unknown> | undefined) : undefined;
  if (!user || user.is_bot || user.deleted) return null;
  const email = (user.profile as Record<string, unknown> | undefined)?.email;
  return typeof email === "string" && email.includes("@") ? email.trim().toLowerCase() : null;
}

/** The text of a Slack token or secret as people paste it: trimmed, nothing else. */
export function cleanPasted(value: string): string {
  return value.trim().replace(/^["']|["']$/g, "");
}

export type SlackChannel = { id: string; name: string; private: boolean };

/** The channels the bot can post review alerts to: public ones, and private ones it is in. */
export async function channelsOf(token: string): Promise<SlackChannel[] | null> {
  const found: SlackChannel[] = [];
  let cursor = "";
  for (let page = 0; page < 5; page++) {
    const reply = await call("conversations.list", token, {
      types: "public_channel,private_channel",
      exclude_archived: "true",
      limit: "200",
      ...(cursor ? { cursor } : {}),
    });
    if (!reply?.ok) return page === 0 ? null : found;
    for (const channel of (reply.channels as Record<string, unknown>[] | undefined) ?? []) {
      if (typeof channel.id !== "string" || typeof channel.name !== "string") continue;
      found.push({ id: channel.id, name: channel.name, private: channel.is_private === true });
    }
    const next = (reply.response_metadata as { next_cursor?: string } | undefined)?.next_cursor;
    if (!next) break;
    cursor = next;
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

/** Joins a public channel, so the bot sees the replies people write there. */
export async function joinChannel(token: string, channel: string): Promise<boolean> {
  const reply = await call("conversations.join", token, { channel });
  return reply?.ok === true;
}

/** Posts a message, in a thread when `threadTs` is given. Returns its ts, or null. */
export async function postMessage(
  token: string,
  message: {
    channel: string;
    text: string;
    threadTs?: string;
    // Posts under this name and picture (needs the app's chat:write.customize scope).
    as?: { name: string; image: string | null };
  },
): Promise<string | null> {
  const reply = await call("chat.postMessage", token, {
    channel: message.channel,
    text: message.text,
    unfurl_links: "false",
    unfurl_media: "false",
    ...(message.threadTs ? { thread_ts: message.threadTs } : {}),
    ...(message.as ? { username: message.as.name.slice(0, 80) } : {}),
    ...(message.as?.image ? { icon_url: message.as.image } : {}),
  });
  return reply?.ok && typeof reply.ts === "string" ? reply.ts : null;
}

/**
 * Whether the app may post under someone else's name and picture: Slack's
 * chat:write.customize scope, which apps made before it was in the manifest lack until
 * they are reinstalled. Slack lists a token's scopes on every answer.
 */
export async function canPostAsOthers(token: string): Promise<boolean> {
  try {
    const response = await fetch(`${slackApiBase()}auth.test`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    });
    const scopes = (response.headers.get("x-oauth-scopes") ?? "").split(",");
    return scopes.map((scope) => scope.trim()).includes("chat:write.customize");
  } catch {
    return false;
  }
}

/** The Slack user with this email address, so a mention can tag them there. */
export async function slackUserByEmail(token: string, email: string): Promise<string | null> {
  const reply = await call("users.lookupByEmail", token, { email });
  const user = reply?.ok ? (reply.user as Record<string, unknown> | undefined) : undefined;
  return typeof user?.id === "string" ? user.id : null;
}

/** A Slack user's name as people see it, for a tag inside a reply. */
export async function nameOf(token: string, slackUserId: string): Promise<string | null> {
  const reply = await call("users.info", token, { user: slackUserId });
  const user = reply?.ok ? (reply.user as Record<string, unknown> | undefined) : undefined;
  const profile = user?.profile as Record<string, unknown> | undefined;
  const name = profile?.display_name || profile?.real_name || user?.real_name || user?.name;
  return typeof name === "string" && name.trim() ? name.trim() : null;
}

/** Escapes text for a Slack message, where &, < and > are markup. */
export function slackEscape(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Slack's markup in a reply, as plain words for the review room: tags become @Name,
 * links their text (or address), channels #name, and Slack's escapes are undone.
 */
export function plainFromSlack(text: string, names: Record<string, string>): string {
  return text
    .replace(/<@([A-Z0-9]+)(?:\|[^>]*)?>/g, (_, id: string) => (names[id] ? `@${names[id]}` : ""))
    .replace(/<#[A-Z0-9]+\|([^>]*)>/g, (_, name: string) => `#${name}`)
    .replace(/<!(here|channel|everyone)[^>]*>/g, (_, word: string) => `@${word}`)
    .replace(/<((?:https?|mailto):[^|>]+)\|([^>]+)>/g, (_, url: string, label: string) =>
      label === url ? url : `${label} (${url})`,
    )
    .replace(/<((?:https?|mailto):[^>]+)>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** A note only one person sees, in the thread they wrote in. */
export async function postEphemeral(
  token: string,
  message: { channel: string; user: string; text: string; threadTs?: string },
): Promise<boolean> {
  const reply = await call("chat.postEphemeral", token, {
    channel: message.channel,
    user: message.user,
    text: message.text,
    ...(message.threadTs ? { thread_ts: message.threadTs } : {}),
  });
  return reply?.ok === true;
}

/** A Slack message the dashboard posted, as Slack names it: its conversation and ts. */
export type SlackMessageRef = { channel: string; ts: string };

/**
 * Posts a message built from Block Kit blocks, with `text` as what notifications and
 * screen readers show. Posting to a person's Slack user id lands in their direct
 * messages with the app. Returns where it went, or null.
 */
export async function postBlocks(
  token: string,
  message: { channel: string; text: string; blocks: unknown[] },
): Promise<SlackMessageRef | null> {
  const reply = await call("chat.postMessage", token, {
    channel: message.channel,
    text: message.text,
    blocks: JSON.stringify(message.blocks),
    unfurl_links: "false",
    unfurl_media: "false",
  });
  if (!reply?.ok || typeof reply.ts !== "string" || typeof reply.channel !== "string") return null;
  return { channel: reply.channel, ts: reply.ts };
}

/** Rewrites a message the app posted, such as taking its buttons away once decided. */
export async function updateBlocks(
  token: string,
  ref: SlackMessageRef,
  message: { text: string; blocks: unknown[] },
): Promise<boolean> {
  const reply = await call("chat.update", token, {
    channel: ref.channel,
    ts: ref.ts,
    text: message.text,
    blocks: JSON.stringify(message.blocks),
  });
  return reply?.ok === true;
}

/** A Slack Web API call with a JSON body, for arguments that are objects. */
async function callJson(
  method: string,
  token: string,
  body: Record<string, unknown>,
): Promise<SlackReply | null> {
  try {
    const response = await fetch(`${slackApiBase()}${method}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json; charset=utf-8",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    return (await response.json()) as SlackReply;
  } catch {
    return null;
  }
}

/** The Work Object Slack shows for a page of ours that opens in its side panel. */
export function embedEntity(options: { url: string; id: string; title: string; product: string }) {
  return {
    url: options.url,
    external_ref: { id: options.id, type: "upload_page" },
    entity_type: "slack#/entities/file",
    entity_payload: {
      attributes: {
        title: { text: options.title },
        product_name: options.product,
        full_size_preview: { is_supported: true, mime_type: "application/vnd.slack-embed" },
      },
      fields: {},
    },
  };
}

/**
 * Posts a message with blocks, and a Work Object card when one is given: pressing the card
 * opens the page in Slack's side panel. An app made before Work Objects were in its
 * manifest refuses the card, so the message then goes without it (its button still opens
 * the page in the browser). Returns where it went, or null.
 */
export async function postWithEntity(
  token: string,
  message: {
    channel: string;
    threadTs: string | null;
    text: string;
    blocks: unknown[];
    entity: ReturnType<typeof embedEntity> | null;
  },
): Promise<(SlackMessageRef & { withCard: boolean }) | null> {
  const base = {
    channel: message.channel,
    text: message.text,
    blocks: message.blocks,
    unfurl_links: false,
    unfurl_media: false,
    ...(message.threadTs ? { thread_ts: message.threadTs } : {}),
  };
  if (message.entity) {
    const reply = await callJson("chat.postMessage", token, {
      ...base,
      metadata: { entities: [message.entity] },
    });
    if (reply?.ok && typeof reply.ts === "string" && typeof reply.channel === "string") {
      return { channel: reply.channel, ts: reply.ts, withCard: true };
    }
  }
  const reply = await callJson("chat.postMessage", token, base);
  if (!reply?.ok || typeof reply.ts !== "string" || typeof reply.channel !== "string") return null;
  return { channel: reply.channel, ts: reply.ts, withCard: false };
}

/** Answers Slack's ask for what to show in the side panel, with the page to load there. */
export async function presentEmbed(
  token: string,
  triggerId: string,
  entity: ReturnType<typeof embedEntity>,
): Promise<boolean> {
  const reply = await callJson("entity.presentDetails", token, {
    trigger_id: triggerId,
    metadata: {
      ...entity,
      entity_payload: {
        ...entity.entity_payload,
        attributes: {
          ...entity.entity_payload.attributes,
          full_size_preview: {
            ...entity.entity_payload.attributes.full_size_preview,
            preview_url: entity.url,
          },
        },
      },
    },
  });
  return reply?.ok === true;
}

/** Tells Slack the panel has nothing to show, with a reason for the person. */
export async function presentGone(token: string, triggerId: string, message: string) {
  await callJson("entity.presentDetails", token, {
    trigger_id: triggerId,
    error: { status: "custom", custom_title: "Link run out", custom_message: message },
  });
}

/** A file someone shared with the app, as Slack describes it. */
export type SlackFile = {
  id: string;
  name: string;
  mimetype: string;
  size: number;
  download: string | null;
  external: boolean;
};

/** Reads Slack's description of a shared file. */
export function readSlackFile(raw: unknown): SlackFile | null {
  if (!raw || typeof raw !== "object") return null;
  const file = raw as Record<string, unknown>;
  if (typeof file.id !== "string" || !file.id) return null;
  const download =
    typeof file.url_private_download === "string"
      ? file.url_private_download
      : typeof file.url_private === "string"
        ? file.url_private
        : null;
  return {
    id: file.id,
    name:
      typeof file.name === "string" && file.name
        ? file.name
        : typeof file.title === "string" && file.title
          ? file.title
          : `Slack file ${file.id}`,
    mimetype: typeof file.mimetype === "string" ? file.mimetype : "",
    size: typeof file.size === "number" ? file.size : 0,
    download,
    external: file.mode === "external" || file.is_external === true,
  };
}

/**
 * The full description of a shared file. Events sometimes carry only its id (Slack says
 * `file_access: "check_file_info"`), so the rest is asked for.
 */
export async function fileInfo(token: string, fileId: string): Promise<SlackFile | null> {
  const reply = await call("files.info", token, { file: fileId });
  return reply?.ok ? readSlackFile(reply.file) : null;
}
