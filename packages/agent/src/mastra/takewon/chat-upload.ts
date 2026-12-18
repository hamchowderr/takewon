import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { dash, dashFor, plainError } from "./convex";

/**
 * In Slack, Discord, Telegram and Teams the agent takes videos through an upload page, not
 * through the chat app: each app caps what a bot can fetch, and the toolkit wants the file
 * in the team's storage anyway. The dashboard posts the page's button in the chat (it opens
 * inside the app where the app allows it), the file goes from the person's device straight
 * to storage, and the chat hears when it is in the Library (convex/review/chatUploads.ts).
 */

type ToolCtx = { agent?: { resourceId?: string } } | undefined;

/** The chat a run is in, as the Chat SDK names it; null outside a chat app. */
export function chatRefOf(resourceId: string | undefined): string | null {
  if (!resourceId?.startsWith("channel:")) return null;
  const ref = resourceId.slice("channel:".length);
  return /^(slack|discord|telegram|teams):/.test(ref) ? ref : null;
}

export const sendUploadPage = createTool({
  id: "send_upload_page",
  description:
    "In Slack, Discord, Telegram or Teams: posts a button that opens an upload page, where the person sends videos or other files (any size) straight to the team's storage and Library. Use it whenever someone wants to give you a file in a chat app, or sent one there. Not for the dashboard, which has its own upload.",
  inputSchema: z.object({}),
  outputSchema: z.object({ sent: z.boolean(), note: z.string() }),
  execute: async (_input, ctx) => {
    const resourceId = (ctx as ToolCtx)?.agent?.resourceId;
    const chatRef = chatRefOf(resourceId);
    if (!chatRef) {
      return {
        sent: false,
        note: "This is the dashboard: tell the person to use Upload in the Library instead.",
      };
    }
    const { client, session } = dashFor(resourceId);
    if (!session.organizationId) throw new Error("No team is open on the dashboard.");
    try {
      await client.mutation(dash.review.chatUploads.makeLink, {
        organizationId: session.organizationId,
        chatRef,
      });
    } catch (caught) {
      throw new Error(plainError(caught));
    }
    return {
      sent: true,
      note: "The button is posted in this chat. Say in one short line that it is there and works for an hour. When a file arrives, the chat is told its Library ID; work on it with find_in_library and run_on_library_file.",
    };
  },
});

export const CHAT_UPLOAD_INSTRUCTIONS = `- Files in a chat app (Slack, Discord, Telegram, Teams): you cannot take a video sent as a chat attachment. In Slack, a video or recording sent to you in a direct message or a message that mentions you is saved to the Library by itself, and the thread is told when it is in: say it is on its way, and do not send an upload page for it. Anywhere else, or for a file over 1 GB, when someone wants to give you a file, use send_upload_page: it posts a button for a page that sends the file straight to the team's storage and Library, any size. Do not paste the page's address yourself.`;
