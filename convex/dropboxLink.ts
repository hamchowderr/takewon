import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { requireMember } from "./lib/authz";
import { encryptSecret } from "./lib/crypto";
import {} from "./lib/dropbox";
import {
  START_TTL_MS,
  apiBase,
  findMine,
  foldersOf,
  ready,
  redirectUri,
  settingsUrl,
  tokens,
} from "./lib/dropboxApi";

// Signing in.

/** Uses up a started sign-in. Null when it is unknown or too old. */
export const takeStart = internalMutation({
  args: { nonce: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("dropboxLinkStarts")
      .withIndex("by_nonce", (q) => q.eq("nonce", args.nonce))
      .unique();
    if (!row) return null;
    await ctx.db.delete(row._id);
    if (Date.now() - row.createdAt > START_TTL_MS) return null;
    return { organizationId: row.organizationId, userId: row.userId };
  },
});

/** Saves a Dropbox a member connected. Returns how it went, for Settings. */
export const saveConnection = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    accountId: v.string(),
    email: v.string(),
    name: v.string(),
    accessTokenCipher: v.string(),
    refreshTokenCipher: v.string(),
    expiresAt: v.number(),
    rootNamespaceId: v.optional(v.string()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const role = await ctx.runQuery(components.betterAuth.members.roleFor, {
      userId: args.userId,
      organizationId: args.organizationId,
    });
    if (!role) return "not_member";
    // One Dropbox belongs to one team, so each file has one home.
    const elsewhere = await ctx.db
      .query("dropboxConnections")
      .withIndex("by_account", (q) => q.eq("accountId", args.accountId))
      .take(10);
    for (const one of elsewhere) {
      if (one.organizationId !== args.organizationId) return "taken";
      if (one.userId !== args.userId) return "taken_here";
    }
    const mine = await findMine(ctx, args.organizationId, args.userId);
    // The same Dropbox signing in again keeps its folders; another one starts over.
    const same = mine?.accountId === args.accountId ? mine : null;
    const fields = {
      ...args,
      connectedAt: same?.connectedAt ?? Date.now(),
      autoImport: mine?.autoImport ?? true,
      needsReconnect: undefined,
    };
    if (mine) {
      if (!same) {
        for (const folder of await foldersOf(ctx, mine._id)) await ctx.db.delete(folder._id);
      }
      await ctx.db.replace(mine._id, fields);
    } else {
      await ctx.db.insert("dropboxConnections", fields);
    }
    return "connected";
  },
});

/** Finishes a Dropbox sign-in: trades the code for tokens, finds the account, saves it. */
export const finishLink = internalAction({
  args: { code: v.string(), state: v.string() },
  returns: v.string(),
  handler: async (ctx, args): Promise<string> => {
    const start = await ctx.runMutation(internal.dropboxLink.takeStart, { nonce: args.state });
    if (!start) return settingsUrl("expired");
    if (!ready()) return settingsUrl("not_ready");
    try {
      const token = await tokens({
        grant_type: "authorization_code",
        code: args.code,
        redirect_uri: redirectUri(),
      });
      if (!token?.refresh_token) return settingsUrl("refused");
      const meResponse = await fetch(`${apiBase()}/2/users/get_current_account`, {
        method: "POST",
        headers: { authorization: `Bearer ${token.access_token}` },
      });
      if (!meResponse.ok) return settingsUrl("refused");
      const me = (await meResponse.json()) as {
        account_id?: string;
        email?: string;
        name?: { display_name?: string };
        root_info?: { root_namespace_id?: string; home_namespace_id?: string };
      };
      if (!me.account_id) return settingsUrl("refused");
      const root = me.root_info?.root_namespace_id;
      const teamSpace = root && root !== me.root_info?.home_namespace_id ? root : undefined;
      const result = await ctx.runMutation(internal.dropboxLink.saveConnection, {
        organizationId: start.organizationId,
        userId: start.userId,
        accountId: me.account_id,
        email: me.email ?? "",
        name: me.name?.display_name || me.email || "Dropbox",
        accessTokenCipher: await encryptSecret(token.access_token),
        refreshTokenCipher: await encryptSecret(token.refresh_token),
        expiresAt: Date.now() + (token.expires_in ?? 14_400) * 1000,
        ...(teamSpace ? { rootNamespaceId: teamSpace } : {}),
      });
      return settingsUrl(result);
    } catch {
      return settingsUrl("unreachable");
    }
  },
});

// Tokens and requests.

export const connection = internalQuery({
  args: { connectionId: v.id("dropboxConnections") },
  handler: async (ctx, args) => await ctx.db.get(args.connectionId),
});

export const patchConnection = internalMutation({
  args: {
    connectionId: v.id("dropboxConnections"),
    fields: v.object({
      accessTokenCipher: v.optional(v.string()),
      expiresAt: v.optional(v.number()),
      needsReconnect: v.optional(v.boolean()),
      lastCheckedAt: v.optional(v.number()),
    }),
  },
  handler: async (ctx, { connectionId, fields }) => {
    if (await ctx.db.get(connectionId)) await ctx.db.patch(connectionId, fields);
  },
});

// Choosing folders.

export const mine = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const row = await findMine(ctx, args.organizationId, userId);
    if (!row) {
      throw new ConvexError({ code: "not_connected", message: "Connect your Dropbox first." });
    }
    return { row, folders: await foldersOf(ctx, row._id) };
  },
});
