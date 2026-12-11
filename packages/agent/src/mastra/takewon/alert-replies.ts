import type { Message } from "chat";

import { postToDashboard } from "./dashboard-site";

/**
 * Written answers to the dashboard's alerts in Discord and Telegram. Their messages can't
 * hold text boxes, so when the agent wants to use a tool that asks first, the alert says
 * to reply to it: "No" and why, or a setting and its new value. Such a reply is handed to
 * the dashboard, which finds the alert by the message replied to and decides as the
 * linked member. A reply to anything else goes on to the agent.
 */

export type AlertReplyAnswer = { handled: boolean; message: string | null };

type Ask = (body: Record<string, string>) => Promise<AlertReplyAnswer | null>;

const askDashboard: Ask = (body) =>
  postToDashboard<AlertReplyAnswer>(
    "/chat/alert-reply",
    body,
    "[alerts] could not pass a reply to the dashboard",
  );

let ask: Ask = askDashboard;

/** For tests: answer the dashboard's side without a deployment. Pass nothing to undo. */
export function useAlertRepliesDashboardForTests(answer?: Ask): void {
  ask = answer ?? askDashboard;
}

type RawDiscord = { channel_id?: string };
type RawTelegram = { chat?: { id?: number | string }; reply_to_message?: { message_id?: number } };

/**
 * What the dashboard needs to find the alert a message may answer. Telegram says which
 * message it replies to ("<chat>:<message>", as the dashboard keeps its alerts). Discord's
 * Gateway doesn't, so its chat and message go, for the dashboard to look up when an ask
 * waits there. Only a direct chat with the bot, where alerts are sent.
 */
export function replyTarget(
  threadId: string,
  messageId: string,
  raw: unknown,
): Record<string, string> | null {
  if (threadId.startsWith("discord:@me:")) {
    const channel = ((raw ?? {}) as RawDiscord).channel_id;
    return channel ? { app: "discord", channelId: channel, messageId } : null;
  }
  if (threadId.startsWith("telegram:")) {
    const message = (raw ?? {}) as RawTelegram;
    const replied = message.reply_to_message?.message_id;
    const chat = message.chat?.id;
    return chat !== undefined && replied !== undefined
      ? { app: "telegram", ref: `${chat}:${replied}` }
      : null;
  }
  return null;
}

/** Whether this message answered an alert, and so needs nothing more from the agent. */
export async function asAlertReply(
  thread: { id: string; post: (text: string) => Promise<unknown> },
  message: Message,
): Promise<boolean> {
  if (message.author.isBot || message.author.isMe || !message.text?.trim()) return false;
  const target = replyTarget(thread.id, message.id, message.raw);
  if (!target) return false;
  const answer = await ask({
    ...target,
    platformUserId: message.author.userId,
    text: message.text,
  });
  if (!answer?.handled) return false;
  if (answer.message) await thread.post(answer.message);
  return true;
}
