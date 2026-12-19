import { ConvexError, v } from "convex/values";
import { components, internal } from "../_generated/api";
import { internalAction, internalMutation, internalQuery, mutation } from "../_generated/server";
import { getCaller } from "../lib/caller";
import { randomHex } from "../lib/crypto";

/**
 * Discord Linked Roles for the community server. The dashboard's Discord app vouches for
 * one fact about a person, whether they are a beta tester, and a Discord server can hand
 * out a role to members who meet it (Server Settings > Roles > Links). No bot has to sit
 * in that server.
 *
 * Discord sends people to the app's Linked Roles Verification URL, the page
 * /discord/linked-role. They are signed in there, so we know their account. It starts a
 * Discord sign-in asking for role_connections.write, and /discord/role-callback writes the
 * role connection with the answer.
 * Docs: https://discord.com/developers/docs/tutorials/configuring-app-metadata-for-linked-roles
 */

/** A sign-in started from the page must come back within this long. */
const START_TTL_MS = 15 * 60 * 1000;

/** The one fact the app vouches for. Type 7 is BOOLEAN_EQUAL: the role needs it to be 1. */
export const ROLE_METADATA = [
  {
    key: "beta_tester",
    name: "Beta tester",
    description: "Approved for the takewon beta",
    type: 7,
  },
];

/** The name Discord shows on the person's connection. */
const PLATFORM_NAME = "takewon";

function discordApi(): string {
  return (process.env.DISCORD_API_URL ?? "https://discord.com/api/v10").replace(/\/+$/, "");
}

function authorizeUrl(): string {
  return process.env.DISCORD_AUTHORIZE_URL ?? "https://discord.com/oauth2/authorize";
}

/** Where Discord sends people back to. It must be one of the app's OAuth2 redirects. */
export function roleRedirectUri(): string {
  return `${(process.env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "")}/discord/role-callback`;
}

/** Back to the page, saying how it went. */
export function rolePageUrl(result: string): string {
  const site = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
  return `${site}/discord/linked-role?discord=${encodeURIComponent(result)}`;
}

/** Starts the Discord sign-in for the signed-in person and returns where to send them. */
export const start = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    const user = await getCaller(ctx);
    if (!user) throw new ConvexError({ code: "unauthenticated", message: "Sign in first." });
    const clientId = process.env.DISCORD_CLIENT_ID;
    if (!clientId || !process.env.DISCORD_CLIENT_SECRET) {
      throw new ConvexError({
        code: "not_ready",
        message: "Discord is not set up on this dashboard yet.",
      });
    }
    const nonce = randomHex();
    await ctx.db.insert("discordRoleLinkStarts", {
      nonce,
      userId: user._id,
      createdAt: Date.now(),
    });
    const url = new URL(authorizeUrl());
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", roleRedirectUri());
    url.searchParams.set("state", nonce);
    url.searchParams.set("scope", "identify role_connections.write");
    url.searchParams.set("prompt", "consent");
    return url.toString();
  },
});

/** Uses up a started sign-in. Null when it is unknown or too old. */
export const takeStart = internalMutation({
  args: { nonce: v.string() },
  returns: v.union(v.null(), v.string()),
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("discordRoleLinkStarts")
      .withIndex("by_nonce", (q) => q.eq("nonce", args.nonce))
      .unique();
    if (!row) return null;
    await ctx.db.delete(row._id);
    if (Date.now() - row.createdAt > START_TTL_MS) return null;
    return row.userId;
  },
});

/** Whether this account is a beta tester who joined: their email has a "joined" row. */
export const isBetaTester = internalQuery({
  args: { userId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const contact = await ctx.runQuery(components.betterAuth.members.contact, {
      userId: args.userId,
    });
    if (!contact) return false;
    const tester = await ctx.db
      .query("betaTesters")
      .withIndex("by_email", (q) => q.eq("email", contact.email.trim().toLowerCase()))
      .first();
    return tester?.status === "joined";
  },
});

/**
 * Finishes the Discord sign-in: trades the code for a token, then writes the person's
 * role connection on the app with whether they are a beta tester.
 */
export const finish = internalAction({
  args: { code: v.string(), state: v.string() },
  returns: v.string(),
  handler: async (ctx, args): Promise<string> => {
    const userId: string | null = await ctx.runMutation(
      internal.integrations.discordLinkedRole.takeStart,
      {
        nonce: args.state,
      },
    );
    if (!userId) return rolePageUrl("expired");
    const clientId = process.env.DISCORD_CLIENT_ID;
    const clientSecret = process.env.DISCORD_CLIENT_SECRET;
    if (!clientId || !clientSecret) return rolePageUrl("not_ready");
    try {
      const tokenResponse = await fetch(`${discordApi()}/oauth2/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code: args.code,
          redirect_uri: roleRedirectUri(),
          client_id: clientId,
          client_secret: clientSecret,
        }).toString(),
      });
      if (!tokenResponse.ok) return rolePageUrl("refused");
      const token = (await tokenResponse.json()) as { access_token?: string };
      if (!token.access_token) return rolePageUrl("refused");
      const tester: boolean = await ctx.runQuery(
        internal.integrations.discordLinkedRole.isBetaTester,
        {
          userId,
        },
      );
      const put = await fetch(
        `${discordApi()}/users/@me/applications/${clientId}/role-connection`,
        {
          method: "PUT",
          headers: {
            authorization: `Bearer ${token.access_token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            platform_name: PLATFORM_NAME,
            metadata: { beta_tester: tester ? 1 : 0 },
          }),
        },
      );
      if (!put.ok) return rolePageUrl("refused");
      return rolePageUrl(tester ? "beta" : "not_beta");
    } catch {
      return rolePageUrl("unreachable");
    }
  },
});

/**
 * Tells Discord which fact the app vouches for. Run once per Discord app, and again only
 * when ROLE_METADATA changes:
 *   npx convex run integrations/discordLinkedRole:registerMetadata
 */
export const registerMetadata = internalAction({
  args: {},
  returns: v.string(),
  handler: async () => {
    const clientId = process.env.DISCORD_CLIENT_ID;
    const botToken = process.env.DISCORD_BOT_TOKEN;
    if (!clientId || !botToken) return "DISCORD_CLIENT_ID and DISCORD_BOT_TOKEN are needed.";
    const response = await fetch(
      `${discordApi()}/applications/${clientId}/role-connections/metadata`,
      {
        method: "PUT",
        headers: { authorization: `Bot ${botToken}`, "content-type": "application/json" },
        body: JSON.stringify(ROLE_METADATA),
      },
    );
    return response.ok ? "registered" : `Discord answered ${response.status}`;
  },
});
