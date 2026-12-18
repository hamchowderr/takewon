import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { authComponent, createAuth } from "./auth";
import { getTicket, listTickets, ticketFixed } from "./mcp/factoryHttp";
import { noStream, openaiAppsChallenge, serverCard } from "./lib/mcpAnswer";
import { authorizationServer, serve } from "./mcp/mcpHttp";

import { preflight, protectedResource } from "./mcp/oauth";
import { canIssue } from "./licence/licenceIssuing";
import { revocationsList } from "./licence/licenceRevocations";
import { stripeInvoicePaid } from "./licence/licenceStripe";
import { emailRoutes } from "./lib/routes/email";
import { cloudEventRoutes } from "./lib/routes/cloudEvents";
import { teamsRoutes } from "./lib/routes/teams";
import { connectionRoutes } from "./lib/routes/connections";
import { agentRoutes } from "./lib/routes/agent";
import { chatRoutes } from "./lib/routes/chat";
import { automationRoutes } from "./lib/routes/automations";

const http = httpRouter();

authComponent.registerRoutes(http, createAuth);

automationRoutes(http);

chatRoutes(http);

agentRoutes(http);

connectionRoutes(http);

teamsRoutes(http);

cloudEventRoutes(http);

// The dashboard as an MCP server, for Claude and other AI agents (mcp.ts).
http.route({ path: "/mcp", method: "POST", handler: serve });
http.route({ path: "/mcp", method: "GET", handler: noStream });
// Who the server is and where to reach it, for directories and apps (MCP Server Cards).
http.route({ path: "/mcp/server-card", method: "GET", handler: serverCard });
http.route({
  path: "/.well-known/openai-apps-challenge",
  method: "GET",
  handler: openaiAppsChallenge,
});
http.route({ path: "/mcp", method: "DELETE", handler: noStream });

// Agents sign in with OAuth (oauth.ts). They find how from the MCP address's metadata.
for (const path of [
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/mcp",
]) {
  http.route({ path, method: "GET", handler: protectedResource });
}
http.route({
  path: "/.well-known/oauth-authorization-server",
  method: "GET",
  handler: authorizationServer,
});
for (const path of [
  "/mcp",
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/mcp",
  "/.well-known/oauth-authorization-server",
]) {
  http.route({ path, method: "OPTIONS", handler: preflight });
}

emailRoutes(http);

// The Factory reads support requests a platform admin sent it and reports them fixed
// (convex/mcp/factoryHttp.ts, docs/factory.md).
http.route({ path: "/factory/tickets", method: "GET", handler: listTickets });
http.route({ pathPrefix: "/factory/tickets/", method: "GET", handler: getTicket });
http.route({ pathPrefix: "/factory/tickets/", method: "POST", handler: ticketFixed });

// The licence service's free key: a self-hosted copy's backend asks for a Registered key
// for its owner, server to server (licenceIssuing.register). Only the deployment holding
// the signing key answers; every other copy says there is nothing here.
// Stripe: a paid takewon Business invoice buys one emailed Business key; a full refund
// or a dispute revokes it.
http.route({ path: "/stripe/licence-invoice", method: "POST", handler: stripeInvoicePaid });
// The signed refund list copies read once a day (convex/licence/licenceRevocations.ts).
http.route({ path: "/licence/revocations", method: "GET", handler: revocationsList });

http.route({
  path: "/licence/register",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const json = (status: number, body: Record<string, unknown>) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    if (!canIssue()) return json(404, { outcome: "not_found" });
    let body: Record<string, unknown> = {};
    try {
      const parsed: unknown = await request.json();
      if (parsed && typeof parsed === "object") body = parsed as Record<string, unknown>;
    } catch {
      body = {};
    }
    const text = (name: string) => (typeof body[name] === "string" ? (body[name] as string) : "");
    const result = await ctx.runMutation(internal.licence.licenceIssuing.register, {
      email: text("email").slice(0, 320),
      copyId: text("copyId"),
      copyUrl: text("copyUrl").slice(0, 400),
    });
    const status = result.outcome === "sent" ? 200 : result.outcome === "invalid" ? 400 : 429;
    return json(status, result);
  }),
});

export default http;
