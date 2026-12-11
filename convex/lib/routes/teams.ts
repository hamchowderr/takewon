import { internal } from "../../_generated/api";
import { httpAction } from "../../_generated/server";
import { fromAgent } from "../agentToken";
import { DEFAULT_BOT_NAME, teamsAppPackage } from "../teamsApp";
import type { HttpRouter } from "convex/server";

export function teamsRoutes(http: HttpRouter): void {
  // The agent server asks who wrote to the bot in Microsoft Teams. Teams' ids and addresses
  // are longer than Slack's, so this one reads its own body.
  http.route({
    path: "/teams/person",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      if (!(await fromAgent(request))) return new Response("Not the agent server", { status: 401 });
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return new Response("Body must be JSON", { status: 400 });
      }
      const text = (key: string) => {
        const value = body[key];
        return typeof value === "string" && value.length > 0 && value.length <= 512 ? value : "";
      };
      const tenantId = text("tenantId");
      const aadObjectId = text("aadObjectId");
      if (!tenantId || !aadObjectId) {
        return new Response("Missing tenantId or aadObjectId", { status: 400 });
      }
      const teamId = text("teamId");
      const serviceUrl = text("serviceUrl");
      // Teams always names an https address to post to; the browser tests' stand-in is local.
      const postable =
        serviceUrl.startsWith("https://") || serviceUrl.startsWith("http://127.0.0.1:");
      const personalConversationId = text("personalConversationId");
      const found = await ctx.runAction(internal.microsoftTeamsChat.person, {
        tenantId,
        aadObjectId,
        ...(teamId && postable ? { team: { teamId, teamName: text("teamName"), serviceUrl } } : {}),
        ...(personalConversationId && postable
          ? { personal: { conversationId: personalConversationId, serviceUrl } }
          : {}),
      });
      return Response.json(found);
    }),
  });

  // Approve or Send back pressed on an alert in Microsoft Teams. Teams hands the press to the
  // agent server, which passes it here with who pressed it (their Microsoft account).
  http.route({
    path: "/teams/alert-action",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      if (!(await fromAgent(request))) return new Response("Not the agent server", { status: 401 });
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return new Response("Body must be JSON", { status: 400 });
      }
      const text = (key: string) => {
        const value = body[key];
        return typeof value === "string" && value.length > 0 && value.length <= 512 ? value : "";
      };
      const decision = text("decision");
      const runStepId = text("runStepId");
      if (!text("tenantId") || !text("aadObjectId") || !runStepId) {
        return new Response("Missing tenantId, aadObjectId or runStepId", { status: 400 });
      }
      if (decision !== "approve" && decision !== "send_back") {
        return new Response("Unknown decision", { status: 400 });
      }
      // A tool the agent asks about: what the person left in the card's inputs.
      const inputs = Object.fromEntries(
        Object.entries(
          body.inputs && typeof body.inputs === "object" ? (body.inputs as object) : {},
        )
          .filter(([key, value]) => typeof value === "string" && key.length <= 128)
          .slice(0, 50)
          .map(([key, value]) => [key, (value as string).slice(0, 2000)]),
      );
      const answer = await ctx.runMutation(internal.microsoftTeams.alertPress, {
        tenantId: text("tenantId"),
        aadObjectId: text("aadObjectId"),
        runStepId,
        decision,
        inputs,
      });
      return Response.json(answer);
    }),
  });

  // A message in a Teams reply thread: when the thread is a review thread, it becomes the
  // writer's reply in the review room, and the agent server does not answer it.
  http.route({
    path: "/teams/review-reply",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      if (!(await fromAgent(request))) return new Response("Not the agent server", { status: 401 });
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return new Response("Body must be JSON", { status: 400 });
      }
      const text = (key: string, limit = 512) => {
        const value = body[key];
        return typeof value === "string" && value.length > 0 && value.length <= limit ? value : "";
      };
      const fields = {
        tenantId: text("tenantId"),
        aadObjectId: text("aadObjectId"),
        conversationId: text("conversationId"),
        rootActivityId: text("rootActivityId"),
        activityId: text("activityId"),
        text: text("text", 20_000),
      };
      if (Object.values(fields).some((value) => !value)) {
        return Response.json({ handled: false });
      }
      const botName = text("botName", 100);
      const answer = await ctx.runAction(internal.microsoftTeamsReview.reply, {
        ...fields,
        ...(botName ? { botName } : {}),
      });
      return Response.json(answer);
    }),
  });

  // The Teams app a team uploads to its Teams: the dashboard's one bot, and its icons.
  http.route({
    path: "/teams/app.zip",
    method: "GET",
    handler: httpAction(async () => {
      const botId = process.env.TEAMS_APP_ID;
      if (!botId) return new Response("Teams is not set up on this dashboard", { status: 404 });
      const name = process.env.TEAMS_APP_NAME || DEFAULT_BOT_NAME;
      const zip = teamsAppPackage({
        botId,
        name,
        siteUrl: process.env.SITE_URL ?? "",
        productSiteUrl: process.env.PRODUCT_SITE_URL,
      });
      return new Response(zip.buffer as ArrayBuffer, {
        headers: {
          "content-type": "application/zip",
          "content-disposition": `attachment; filename="${name.replace(/[^\w .-]/g, "")} for Teams.zip"`,
        },
      });
    }),
  });
}
