import { slackQuestion } from "./chat";
import { internal } from "../../_generated/api";
import { httpAction } from "../../_generated/server";
import { decryptSecret } from "../crypto";
import type { HttpRouter } from "convex/server";

export function agentRoutes(http: HttpRouter): void {
  // The agent server asks before one of the agent's own schedules fires: may this team
  // (and person, when known) still start something? Only a caller holding
  // MASTRA_JWT_SECRET is answered.
  http.route({
    path: "/agent/scheduled-turn",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const asked = await slackQuestion(request);
      if (asked instanceof Response) return asked;
      if (!asked.organizationId) return new Response("Missing organizationId", { status: 400 });
      const answer = await ctx.runMutation(internal.team.access.scheduledTurn, {
        organizationId: asked.organizationId,
        ...(asked.userId ? { userId: asked.userId } : {}),
      });
      return Response.json(answer);
    }),
  });

  // The agent server asks for a team's own Anthropic key here, to run that team's chats and
  // AI steps on it (anthropicKey.ts). 404 when the team has none. Only a caller holding
  // MASTRA_JWT_SECRET is answered.
  http.route({
    path: "/agent/team-key",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const asked = await slackQuestion(request);
      if (asked instanceof Response) return asked;
      if (!asked.organizationId) return new Response("Missing organizationId", { status: 400 });
      const cipher = await ctx.runQuery(internal.integrations.anthropicKey.forAgent, {
        organizationId: asked.organizationId,
      });
      if (!cipher) return new Response("No key", { status: 404 });
      return Response.json({ key: await decryptSecret(cipher) });
    }),
  });

  // The agent server asks here for an access token to the team's ChatGPT plan, to run a
  // turn on one of the plan's models (chatgptPlan.ts). 404 when the team has no sign-in, and
  // always on the hosted edition. Only a caller holding MASTRA_JWT_SECRET is answered.
  http.route({
    path: "/agent/chatgpt-plan",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const asked = await slackQuestion(request);
      if (asked instanceof Response) return asked;
      if (!asked.organizationId) return new Response("Missing organizationId", { status: 400 });
      const plan = await ctx.runAction(internal.integrations.chatgptPlan.tokenFor, {
        organizationId: asked.organizationId,
      });
      if (!plan) return new Response("No ChatGPT plan", { status: 404 });
      return Response.json(plan);
    }),
  });
}
