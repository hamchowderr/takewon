import { internal } from "../../_generated/api";
import { httpAction } from "../../_generated/server";
import { fromAgent } from "../agentToken";
import type { HttpRouter } from "convex/server";

// The agent server asks for a Slack workspace's token and signing secret here, and who a
// Slack user is on the team. Only a caller holding MASTRA_JWT_SECRET is answered.
export async function slackQuestion(request: Request): Promise<Record<string, string> | Response> {
  if (!(await fromAgent(request))) return new Response("Not the agent server", { status: 401 });
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const fields: Record<string, string> = {};
    for (const [key, value] of Object.entries(body)) {
      if (typeof value === "string" && value.length > 0 && value.length <= 64) fields[key] = value;
    }
    return fields;
  } catch {
    return new Response("Body must be JSON", { status: 400 });
  }
}

export function chatRoutes(http: HttpRouter): void {
  http.route({
    path: "/slack/installation",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const asked = await slackQuestion(request);
      if (asked instanceof Response) return asked;
      if (!asked.slackTeamId) return new Response("Missing slackTeamId", { status: 400 });
      const found = await ctx.runAction(internal.slack.installation, {
        slackTeamId: asked.slackTeamId,
      });
      return Response.json(found, { status: found ? 200 : 404 });
    }),
  });

  http.route({
    path: "/slack/person",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const asked = await slackQuestion(request);
      if (asked instanceof Response) return asked;
      if (!asked.slackTeamId || !asked.slackUserId) {
        return new Response("Missing slackTeamId or slackUserId", { status: 400 });
      }
      const found = await ctx.runAction(internal.slack.person, {
        slackTeamId: asked.slackTeamId,
        slackUserId: asked.slackUserId,
      });
      return Response.json(found);
    }),
  });

  // Someone sent "link <code>" to a team's Slack app: their Slack account is linked to the
  // member who made the code in Settings, for a Slack email that is not their email here.
  http.route({
    path: "/slack/link",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const asked = await slackQuestion(request);
      if (asked instanceof Response) return asked;
      if (!asked.slackTeamId || !asked.slackUserId || !asked.code) {
        return new Response("Missing slackTeamId, slackUserId or code", { status: 400 });
      }
      const answer = await ctx.runMutation(internal.slack.useLinkCode, {
        code: asked.code,
        slackTeamId: asked.slackTeamId,
        slackUserId: asked.slackUserId,
      });
      return Response.json(answer);
    }),
  });

  // Slack events the dashboard passes on from /api/slack/events: replies in a review's
  // Slack thread. Checked with the workspace's own signing secret, not the agent token.
  http.route({
    path: "/slack/events",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const status = await ctx.runAction(internal.slackReview.takeEvent, {
        body: await request.text(),
        timestamp: request.headers.get("x-slack-request-timestamp") ?? "",
        signature: request.headers.get("x-slack-signature") ?? "",
        now: Date.now(),
      });
      return new Response(null, { status });
    }),
  });

  // Someone opened the upload page's card in Slack: Slack asks what its side panel shows.
  // Passed on from /api/slack/events; checked with the workspace's own signing secret.
  http.route({
    path: "/slack/entity-details",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const status = await ctx.runAction(internal.chatUploads.takeEntityDetails, {
        body: await request.text(),
        timestamp: request.headers.get("x-slack-request-timestamp") ?? "",
        signature: request.headers.get("x-slack-signature") ?? "",
        now: Date.now(),
      });
      return new Response(null, { status });
    }),
  });

  // A video or recording sent to the Slack app: copied into the team's bucket. Passed on
  // from /api/slack/events; checked with the workspace's own signing secret.
  http.route({
    path: "/slack/files",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const status = await ctx.runAction(internal.slackFiles.takeEvent, {
        body: await request.text(),
        timestamp: request.headers.get("x-slack-request-timestamp") ?? "",
        signature: request.headers.get("x-slack-signature") ?? "",
        now: Date.now(),
      });
      return new Response(null, { status });
    }),
  });

  // Approve or Send back pressed on an alert in Slack, passed on from /api/slack/events.
  // Checked with the workspace's own signing secret.
  http.route({
    path: "/slack/actions",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const status = await ctx.runAction(internal.chatAlertPresses.takeSlackPress, {
        body: await request.text(),
        timestamp: request.headers.get("x-slack-request-timestamp") ?? "",
        signature: request.headers.get("x-slack-signature") ?? "",
        now: Date.now(),
      });
      return new Response(null, { status });
    }),
  });

  // A message written in a Discord thread, handed over by the agent server's Gateway
  // connection: a teammate's reply in a review's thread comes into the review. Only a
  // caller holding MASTRA_JWT_SECRET is answered.
  http.route({
    path: "/discord/review-reply",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      if (!(await fromAgent(request))) return new Response("Not the agent server", { status: 401 });
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return new Response("Body must be JSON", { status: 400 });
      }
      const field = (name: string, max: number) =>
        typeof body[name] === "string" && (body[name] as string).length <= max
          ? (body[name] as string)
          : "";
      const args = {
        guildId: field("guildId", 64),
        threadId: field("threadId", 64),
        messageId: field("messageId", 64),
        discordUserId: field("discordUserId", 64),
        text: field("text", 4000),
      };
      if (!args.guildId || !args.threadId || !args.messageId || !args.discordUserId) {
        return new Response("Missing guildId, threadId, messageId or discordUserId", {
          status: 400,
        });
      }
      return Response.json(await ctx.runAction(internal.discordReview.takeReply, args));
    }),
  });

  // Approve or Send back pressed on an alert in Discord. Discord delivers presses to the
  // agent server's Gateway connection, which passes them on. Only a caller holding
  // MASTRA_JWT_SECRET is answered.
  http.route({
    path: "/discord/alert-action",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const asked = await slackQuestion(request);
      if (asked instanceof Response) return asked;
      const decision = asked.decision;
      if (
        !asked.runStepId ||
        !asked.discordUserId ||
        (decision !== "approve" && decision !== "send_back")
      ) {
        return new Response("Missing runStepId, discordUserId or decision", { status: 400 });
      }
      const answer = await ctx.runAction(internal.chatAlertPresses.discordPress, {
        runStepId: asked.runStepId,
        discordUserId: asked.discordUserId,
        decision,
      });
      return Response.json(answer);
    }),
  });

  // A reply in Discord or Telegram to an alert about a tool the agent wants to use, handed
  // over by the agent server. Only a caller holding MASTRA_JWT_SECRET is answered.
  http.route({
    path: "/chat/alert-reply",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      if (!(await fromAgent(request))) return new Response("Not the agent server", { status: 401 });
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return new Response("Body must be JSON", { status: 400 });
      }
      const text = (key: string, most: number) => {
        const value = body[key];
        return typeof value === "string" && value.trim() && value.length <= most ? value : "";
      };
      if (!text("platformUserId", 64) || !text("text", 2000)) {
        return Response.json({ handled: false, message: null });
      }
      // Discord: the chat and the message, as what it replies to is looked up.
      if (body.app === "discord" && text("channelId", 64) && text("messageId", 64)) {
        const answer = await ctx.runAction(internal.chatAlerts.replyFromDiscord, {
          channel: text("channelId", 64),
          message: text("messageId", 64),
          discordUserId: text("platformUserId", 64),
          text: text("text", 2000),
        });
        return Response.json(answer);
      }
      // Telegram: the message it replies to, as "<chat>:<message>".
      if (body.app !== "telegram" || !text("ref", 128)) {
        return new Response("Missing app, ref or message", { status: 400 });
      }
      const answer = await ctx.runMutation(internal.chatAlerts.replyFromChat, {
        app: "telegram",
        ref: text("ref", 128),
        platformUserId: text("platformUserId", 64),
        text: text("text", 2000),
      });
      return Response.json(answer);
    }),
  });

  // The agent server asks who a Discord user is on the team that owns the server they
  // wrote in. Only a caller holding MASTRA_JWT_SECRET is answered.
  http.route({
    path: "/discord/person",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const asked = await slackQuestion(request);
      if (asked instanceof Response) return asked;
      if (!asked.guildId || !asked.discordUserId) {
        return new Response("Missing guildId or discordUserId", { status: 400 });
      }
      const found = await ctx.runAction(internal.discord.person, {
        guildId: asked.guildId,
        discordUserId: asked.discordUserId,
      });
      return Response.json(found);
    }),
  });

  // The agent server asks who a Telegram user is on the team: in a group, the team that
  // added the bot there; in a direct chat, the team they linked last. Only a caller
  // holding MASTRA_JWT_SECRET is answered.
  http.route({
    path: "/telegram/person",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const asked = await slackQuestion(request);
      if (asked instanceof Response) return asked;
      if (!asked.chatId || !asked.telegramUserId) {
        return new Response("Missing chatId or telegramUserId", { status: 400 });
      }
      const found = await ctx.runAction(internal.telegram.person, {
        chatId: asked.chatId,
        telegramUserId: asked.telegramUserId,
        isGroup: asked.isGroup === "true",
      });
      return Response.json(found);
    }),
  });

  // Someone sent the bot /start with a code from Settings: link them, or the group, to the
  // team. Only a caller holding MASTRA_JWT_SECRET is answered.
  http.route({
    path: "/telegram/link",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const asked = await slackQuestion(request);
      if (asked instanceof Response) return asked;
      if (!asked.code || !asked.chatId || !asked.telegramUserId) {
        return new Response("Missing code, chatId or telegramUserId", { status: 400 });
      }
      const found = await ctx.runMutation(internal.telegram.link, {
        code: asked.code,
        chatId: asked.chatId,
        telegramUserId: asked.telegramUserId,
        isGroup: asked.isGroup === "true",
        telegramName: asked.telegramName || "Telegram account",
        ...(asked.chatTitle ? { chatTitle: asked.chatTitle } : {}),
        ...(asked.username ? { username: asked.username } : {}),
      });
      return Response.json(found);
    }),
  });

  // Someone pressed Approve or Send back on an alert in Telegram. Only a caller holding
  // MASTRA_JWT_SECRET is answered.
  http.route({
    path: "/telegram/decide",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const asked = await slackQuestion(request);
      if (asked instanceof Response) return asked;
      const decision = asked.decision;
      if (
        !asked.runStepId ||
        !asked.telegramUserId ||
        (decision !== "approve" && decision !== "send_back")
      ) {
        return new Response("Missing runStepId, telegramUserId or decision", { status: 400 });
      }
      const found = await ctx.runMutation(internal.telegram.decide, {
        runStepId: asked.runStepId,
        telegramUserId: asked.telegramUserId,
        decision,
      });
      return Response.json(found);
    }),
  });

  // A reply in a Telegram group to one of the bot's posts about a review. A linked
  // teammate's reply goes into the review room. Only a caller holding MASTRA_JWT_SECRET is
  // answered.
  http.route({
    path: "/telegram/review-reply",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      if (!(await fromAgent(request))) return new Response("Not the agent server", { status: 401 });
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return new Response("Body must be JSON", { status: 400 });
      }
      const replyTo = Number(body.replyTo);
      const messageId = Number(body.messageId);
      if (
        typeof body.chatId !== "string" ||
        typeof body.telegramUserId !== "string" ||
        typeof body.text !== "string" ||
        !Number.isInteger(replyTo) ||
        !Number.isInteger(messageId)
      ) {
        return new Response("Missing chatId, telegramUserId, text, replyTo or messageId", {
          status: 400,
        });
      }
      const answer = await ctx.runMutation(internal.telegramReview.reply, {
        chatId: body.chatId.slice(0, 64),
        telegramUserId: body.telegramUserId.slice(0, 64),
        text: body.text.slice(0, 4000),
        replyTo,
        messageId,
      });
      return Response.json(answer);
    }),
  });
}
