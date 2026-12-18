import { channelToolScopeResolver } from "@mastra/core/channels";
import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { chatRefOf } from "./chat-upload";
import { dash, dashFor, plainError } from "./convex";

/**
 * # Files the agent gives back in a chat app
 *
 * In Slack, Discord, Telegram and Teams a link to the dashboard needs a sign-in and shows
 * nothing in the channel. So the agent shares a Library file with `share_in_chat`: the
 * file is attached to the message when it fits what the app takes from a bot, so it plays
 * or shows right there, and a link to the file itself in the team's storage (signed for a
 * week, no sign-in) always goes with it, for anything bigger.
 */

const MIB = 1024 * 1024;

/**
 * The most this sends as an attachment in each app. Discord takes 10 MB from a bot in a
 * server without boosts, Telegram 50 MB, Slack up to 1 GB (held to 100 MB here, since the
 * file passes through this server). Teams takes files from a bot only through SharePoint,
 * so it gets the link.
 */
const ATTACH_LIMITS: Record<string, number> = {
  slack: 100 * MIB,
  discord: 10 * MIB,
  telegram: 50 * MIB,
  teams: 0,
};

export type SharedFile = {
  shortId: string;
  title: string;
  kind: "video" | "audio" | "image" | "other";
  size: number | null;
  url: string;
  expiresAt: number;
};

/** Whether a file goes along as an attachment in this app. */
export function attachable(platform: string, file: { kind: string; size: number | null }) {
  const limit = ATTACH_LIMITS[platform] ?? 0;
  return file.kind !== "other" && file.size !== null && file.size > 0 && file.size <= limit;
}

function sizeText(bytes: number | null): string {
  if (bytes === null) return "";
  if (bytes >= 1024 * MIB) return ` (${(bytes / (1024 * MIB)).toFixed(1)} GB)`;
  if (bytes >= MIB) return ` (${Math.round(bytes / MIB)} MB)`;
  return ` (${Math.max(1, Math.round(bytes / 1024))} KB)`;
}

/** The message that goes with the files: each one's name and its link. */
export function shareText(
  files: (SharedFile & { attached: boolean })[],
  note: string | undefined,
): string {
  const lines = files.map(
    (file) =>
      `**${file.shortId}** ${file.title}${sizeText(file.size)}: [${file.attached ? "Download" : "Open"}](${file.url})`,
  );
  const week = "Links work for 7 days, with no sign-in.";
  return [note?.trim(), ...lines, week].filter(Boolean).join("\n");
}

/** The file's size from storage, when the Library does not know it. */
async function sizeOf(url: string): Promise<number | null> {
  try {
    const answer = await fetch(url, {
      headers: { range: "bytes=0-0" },
      signal: AbortSignal.timeout(15_000),
    });
    const total = /\/(\d+)$/.exec(answer.headers.get("content-range") ?? "")?.[1];
    await answer.body?.cancel().catch(() => null);
    return total ? Number(total) : null;
  } catch {
    return null;
  }
}

function filenameOf(file: SharedFile): string {
  const fromUrl = decodeURIComponent(new URL(file.url).pathname.split("/").pop() ?? "");
  const ending = /\.[a-z0-9]{2,5}$/i.exec(fromUrl)?.[0] ?? "";
  const name = file.title.replace(/[\\/:*?"<>|]+/g, " ").trim() || file.shortId;
  return name.toLowerCase().endsWith(ending.toLowerCase()) ? name : `${name}${ending}`;
}

type Poster = {
  platform: string;
  post: (message: {
    markdown: string;
    files?: { data: Buffer; filename: string; mimeType?: string }[];
  }) => Promise<unknown>;
};

type ToolCtx = { agent?: { resourceId?: string } } | undefined;

/** Posts in the conversation the run is in, through that app's adapter. */
async function posterFor(ctx: unknown): Promise<Poster> {
  const scope = await channelToolScopeResolver().resolve(ctx as never);
  return {
    platform: scope.platform,
    post: async (message) => await scope.adapter.postMessage(scope.threadId, message),
  };
}

/** Shares files in the chat; `poster` stands in for the chat app in tests. */
export async function shareInChat(
  files: SharedFile[],
  note: string | undefined,
  poster: Poster,
): Promise<{ attached: string[]; linked: string[] }> {
  const ready: (SharedFile & { attached: boolean; data?: Buffer })[] = [];
  for (const file of files) {
    const size = file.size ?? (await sizeOf(file.url));
    const sized = { ...file, size };
    if (!attachable(poster.platform, sized)) {
      ready.push({ ...sized, attached: false });
      continue;
    }
    try {
      const answer = await fetch(file.url, { signal: AbortSignal.timeout(120_000) });
      if (!answer.ok) throw new Error(String(answer.status));
      const data = Buffer.from(await answer.arrayBuffer());
      const fits = data.byteLength <= (ATTACH_LIMITS[poster.platform] ?? 0);
      ready.push({ ...sized, attached: fits, ...(fits ? { data } : {}) });
    } catch {
      ready.push({ ...sized, attached: false });
    }
  }
  const markdown = shareText(ready, note);
  const attachments = ready.flatMap((file) =>
    file.attached && file.data ? [{ data: file.data, filename: filenameOf(file) }] : [],
  );
  try {
    await poster.post(attachments.length > 0 ? { markdown, files: attachments } : { markdown });
  } catch (caught) {
    if (attachments.length === 0) throw caught;
    // The app refused the files (a Slack app without files:write, say): the links still go.
    const linksOnly = ready.map((file) => ({ ...file, attached: false }));
    await poster.post({ markdown: shareText(linksOnly, note) });
    return { attached: [], linked: ready.map((file) => file.shortId) };
  }
  return {
    attached: ready.filter((file) => file.attached).map((file) => file.shortId),
    linked: ready.filter((file) => !file.attached).map((file) => file.shortId),
  };
}

export const shareInChatTool = createTool({
  id: "share_in_chat",
  description:
    "In Slack, Discord, Telegram or Teams: posts Library files in this chat by their short IDs (C99, V12, I3). Each is attached so it plays or shows right in the channel when it fits the app, always with a link to the file that works for 7 days with no sign-in. Use it whenever you give someone a clip, video, sound or picture in a chat app. Not for the dashboard, where you link to the Library page.",
  inputSchema: z.object({
    ids: z.array(z.string()).min(1).max(10).describe("Library short IDs, such as C99"),
    note: z.string().max(500).optional().describe("One short line to post with the files"),
  }),
  outputSchema: z.object({
    attached: z.array(z.string()),
    linked: z.array(z.string()),
    note: z.string(),
  }),
  execute: async (input, ctx) => {
    const resourceId = (ctx as ToolCtx)?.agent?.resourceId;
    if (!chatRefOf(resourceId)) {
      return {
        attached: [],
        linked: [],
        note: "This is the dashboard: link to each file's Library page instead.",
      };
    }
    const { client, session } = dashFor(resourceId);
    if (!session.organizationId) throw new Error("No team is open on the dashboard.");
    let files: SharedFile[];
    try {
      files = await client.action(dash.library.library.shareLinks, {
        organizationId: session.organizationId,
        shortIds: input.ids,
      });
    } catch (caught) {
      throw new Error(plainError(caught));
    }
    if (files.length === 0) {
      return { attached: [], linked: [], note: "None of those IDs are in the Library." };
    }
    const shared = await shareInChat(files, input.note, await posterFor(ctx));
    return {
      ...shared,
      note: "They are posted in this chat with their links. Do not post the links again; say one short line at most.",
    };
  },
});

export const CHAT_SHARE_INSTRUCTIONS = `- Giving files in a chat app: to give someone a clip, video, sound or picture in Slack, Discord, Telegram or Teams, use share_in_chat with the files' short IDs. It attaches each file so it plays in the channel when the app allows, with a link that works for a week without signing in. Never send dashboard links there for this; they need a sign-in.`;
