import type { ChatApp } from "../review/chatUploads";

/**
 * Where in a chat app the agent was asked for an upload page, read from the agent
 * server's thread id (the Chat SDK's, which the agent sends as `chatRef`):
 *
 * - Slack `slack:<channel>[:<thread ts>]`
 * - Telegram `telegram:<chat id>[:<topic id>]` (a group's chat id starts with "-")
 * - Discord `discord:<guild id or @me>:<channel id>[:<thread id>]`
 * - Teams `teams:<conversation id>:<service url>[:<kind>]`, both base64url
 */
export type ChatPlace =
  | { app: "slack"; channel: string; threadTs: string | null }
  | { app: "telegram"; chatId: string; topicId: number | null; isPrivate: boolean }
  | { app: "discord"; channelId: string; inThread: boolean }
  | { app: "teams_chat"; conversationId: string; serviceUrl: string };

function fromBase64Url(text: string): string | null {
  try {
    const padded = text.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(padded + "=".repeat((4 - (padded.length % 4)) % 4)), (c) =>
      c.charCodeAt(0),
    );
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/** The place a thread id names, or null when it names none of the four apps. */
export function placeOf(chatRef: string): ChatPlace | null {
  const parts = chatRef.split(":");
  switch (parts[0]) {
    case "slack":
      if (parts.length < 2 || parts.length > 3 || !parts[1]) return null;
      return { app: "slack", channel: parts[1], threadTs: parts[2] || null };
    case "telegram": {
      if (parts.length < 2 || parts.length > 3 || !parts[1] || parts[1] === "biz") return null;
      const topic = parts[2] ? Number.parseInt(parts[2], 10) : null;
      return {
        app: "telegram",
        chatId: parts[1],
        topicId: topic !== null && Number.isFinite(topic) ? topic : null,
        // Private chats have positive ids; groups and channels negative ones.
        isPrivate: !parts[1].startsWith("-"),
      };
    }
    case "discord":
      if (parts.length < 3 || !parts[2]) return null;
      // Discord opens no Activity in a thread, so the page goes there as a link.
      return { app: "discord", channelId: parts[3] || parts[2], inThread: Boolean(parts[3]) };
    case "teams": {
      if (parts.length < 3) return null;
      const conversationId = fromBase64Url(parts[1] ?? "");
      const serviceUrl = fromBase64Url(parts[2] ?? "");
      if (!conversationId || !serviceUrl || !/^https?:\/\//.test(serviceUrl)) return null;
      return { app: "teams_chat", conversationId, serviceUrl };
    }
    default:
      return null;
  }
}

/** The app a thread id belongs to, as the upload links name it. */
export function appOf(chatRef: string): ChatApp | null {
  return placeOf(chatRef)?.app ?? null;
}

/**
 * A Teams link that opens a page in a dialog inside Teams (a "dialog deep link"). The
 * page's domain must be in the app's validDomains, which the app package sets.
 */
export function teamsDialogLink(appId: string, url: string, title: string): string {
  const params = new URLSearchParams({
    url,
    height: "large",
    width: "large",
    title,
    fallbackUrl: url,
  });
  return `https://teams.microsoft.com/l/task/${encodeURIComponent(appId)}?${params.toString()}`;
}
