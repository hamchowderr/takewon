import { PRODUCT_NAME } from "@takewon/automation-core";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { botToken } from "./microsoftTeamsApp/channels";
import { call as telegramCall } from "./chatAlerts/telegram";
import { decryptSecret } from "./crypto";
import { postMessage as postToDiscord } from "./discordApi";
import { embedEntity, postWithEntity } from "./slackApi";
import { type ChatPlace, teamsDialogLink } from "./chatUploadPlaces";

/**
 * Posts the upload page in the chat it was asked for in, in the way each app opens a page
 * inside itself:
 *
 * - Telegram: a Mini App button in a private chat (Telegram only allows those there); a
 *   plain link button in a group.
 * - Slack: a Work Object card that opens the page in Slack's side panel, with a button for
 *   the browser too.
 * - Teams: a card whose button opens the page in a Teams dialog.
 * - Discord: a button that opens the page inside Discord as an Activity, when the team's
 *   storage is the one the Activity can reach (discordActivity.ts), and always a link
 *   button for the browser.
 */

export const CHOOSE = "Choose files";
/** The Discord button that opens the page as an Activity (the agent server answers it). */
export const DISCORD_ACTIVITY_BUTTON = "takewon_upload_activity";

export function offerText(minutes: number): string {
  return `Send your files here. They go straight to your team's storage and into the Library, any size. The link works for ${minutes} minutes.`;
}

async function slackToken(ctx: ActionCtx, organizationId: string): Promise<string | null> {
  const connection = await ctx.runQuery(internal.review.chatAlertPresses.slackConnectionOf, {
    organizationId,
  });
  return connection ? await decryptSecret(connection.botTokenCipher) : null;
}

/** Posts a Teams message to a conversation. */
async function teamsPost(
  place: Extract<ChatPlace, { app: "teams_chat" }>,
  activity: Record<string, unknown>,
): Promise<boolean> {
  const token = await botToken();
  if (!token) return false;
  const response = await fetch(
    `${place.serviceUrl.replace(/\/+$/, "")}/v3/conversations/${encodeURIComponent(
      place.conversationId,
    )}/activities`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ type: "message", ...activity }),
      signal: AbortSignal.timeout(15_000),
    },
  ).catch(() => null);
  return response?.ok === true;
}

/** Posts the page where it was asked for. Returns whether the chat app took it. */
export async function offerUploadPage(
  ctx: ActionCtx,
  args: {
    organizationId: string;
    place: ChatPlace;
    url: string;
    linkId: string;
    minutes: number;
    /** Discord only: the page also opens inside Discord as an Activity. */
    discordActivity?: boolean;
  },
): Promise<boolean> {
  const { place, url } = args;
  const text = offerText(args.minutes);
  switch (place.app) {
    case "telegram": {
      const button = place.isPrivate ? { text: CHOOSE, web_app: { url } } : { text: CHOOSE, url };
      try {
        await telegramCall("sendMessage", {
          chat_id: place.chatId,
          ...(place.topicId ? { message_thread_id: place.topicId } : {}),
          text,
          reply_markup: { inline_keyboard: [[button]] },
        });
        return true;
      } catch {
        return false;
      }
    }
    case "slack": {
      const token = await slackToken(ctx, args.organizationId);
      if (!token) return false;
      const sent = await postWithEntity(token, {
        channel: place.channel,
        threadTs: place.threadTs,
        text: `${text} ${url}`,
        blocks: [
          { type: "section", text: { type: "mrkdwn", text } },
          {
            type: "actions",
            elements: [
              {
                type: "button",
                text: { type: "plain_text", text: CHOOSE },
                url,
                action_id: "takewon_upload_page",
                style: "primary",
              },
            ],
          },
        ],
        entity: embedEntity({
          url,
          id: args.linkId,
          title: `Send files to ${PRODUCT_NAME}`,
          product: PRODUCT_NAME,
        }),
      });
      return sent !== null;
    }
    case "teams_chat": {
      const appId = process.env.TEAMS_APP_ID;
      if (!appId) return false;
      return await teamsPost(place, {
        summary: "Send files",
        attachments: [
          {
            contentType: "application/vnd.microsoft.card.adaptive",
            content: {
              type: "AdaptiveCard",
              $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
              version: "1.4",
              body: [{ type: "TextBlock", text, wrap: true }],
              actions: [
                {
                  type: "Action.OpenUrl",
                  title: CHOOSE,
                  url: teamsDialogLink(appId, url, "Send files"),
                },
              ],
            },
          },
        ],
      });
    }
    case "discord": {
      const buttons = args.discordActivity
        ? [
            { type: 2, style: 1, label: CHOOSE, custom_id: DISCORD_ACTIVITY_BUTTON },
            { type: 2, style: 5, label: "Open in browser", url },
          ]
        : [{ type: 2, style: 5, label: CHOOSE, url }];
      const sent = await postToDiscord(place.channelId, {
        content: text,
        components: [{ type: 1, components: buttons }],
      });
      return sent !== null;
    }
  }
}

/** Says in the chat that a file from the page arrived. */
export async function sayArrived(
  ctx: ActionCtx,
  args: { organizationId: string; place: ChatPlace; text: string },
): Promise<boolean> {
  const { place, text } = args;
  switch (place.app) {
    case "telegram":
      try {
        await telegramCall("sendMessage", {
          chat_id: place.chatId,
          ...(place.topicId ? { message_thread_id: place.topicId } : {}),
          text,
        });
        return true;
      } catch {
        return false;
      }
    case "slack": {
      const token = await slackToken(ctx, args.organizationId);
      if (!token) return false;
      const sent = await postWithEntity(token, {
        channel: place.channel,
        threadTs: place.threadTs,
        text,
        blocks: [{ type: "section", text: { type: "mrkdwn", text } }],
        entity: null,
      });
      return sent !== null;
    }
    case "teams_chat":
      return await teamsPost(place, { text, textFormat: "markdown" });
    case "discord":
      return (await postToDiscord(place.channelId, { content: text, components: [] })) !== null;
  }
}

/** The arrival note, written for each app's way of linking. */
export function arrivedText(
  app: ChatPlace["app"],
  file: { fileName: string; shortId: string | null; libraryUrl: string | null },
): string {
  const id = file.shortId ?? "a new file";
  const name = file.fileName;
  if (!file.libraryUrl) {
    return `Got ${name}. It is in the Library as ${id}. Tell me what to do with it.`;
  }
  const link =
    app === "slack"
      ? `<${file.libraryUrl}|${id}>`
      : app === "telegram"
        ? `${id} (${file.libraryUrl})`
        : `[${id}](${file.libraryUrl})`;
  return `Got ${name}. It is in the Library as ${link}. Tell me what to do with it.`;
}
