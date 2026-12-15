import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { requireMember } from "./lib/authz";
import { encryptSecret } from "./lib/crypto";
import {} from "./lib/microsoft";
import {
  START_TTL_MS,
  findMine,
  forgetChannels,
  graphBase,
  itemKey,
  ready,
  redirectUri,
  settingsUrl,
  tokens,
} from "./lib/microsoftGraph";

// Signing in.

/** Uses up a started sign-in. Null when it is unknown or too old. */
export const takeStart = internalMutation({
  args: { nonce: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("microsoftLinkStarts")
      .withIndex("by_nonce", (q) => q.eq("nonce", args.nonce))
      .unique();
    if (!row) return null;
    await ctx.db.delete(row._id);
    if (Date.now() - row.createdAt > START_TTL_MS) return null;
    return {
      organizationId: row.organizationId,
      userId: row.userId,
      shared: row.shared ?? false,
      channels: row.channels ?? false,
    };
  },
});

/** Saves a Microsoft account a member connected. Returns how it went, for Settings. */
export const saveConnection = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    msUserId: v.string(),
    msEmail: v.string(),
    msName: v.string(),
    accessTokenCipher: v.string(),
    refreshTokenCipher: v.string(),
    expiresAt: v.number(),
    // Microsoft allowed reading files shared with the member on this sign-in.
    shared: v.optional(v.boolean()),
    // Microsoft allowed reading the member's Teams channels and their files.
    channels: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const role = await ctx.runQuery(components.betterAuth.members.roleFor, {
      userId: args.userId,
      organizationId: args.organizationId,
    });
    if (!role) return "not_member";
    // One Microsoft account belongs to one team, so each recording has one home.
    const elsewhere = await ctx.db
      .query("microsoftConnections")
      .withIndex("by_ms_user", (q) => q.eq("msUserId", args.msUserId))
      .take(10);
    for (const one of elsewhere) {
      if (one.organizationId !== args.organizationId) return "taken";
      if (one.userId !== args.userId) return "taken_here";
    }
    const mine = await findMine(ctx, args.organizationId, args.userId);
    // The same account signing in again keeps its watch and folder; another starts over.
    const same = mine?.msUserId === args.msUserId ? mine : null;
    const { shared, channels, ...account } = args;
    const channelsGranted = Boolean(channels || same?.channelsGranted);
    const sharedGranted = Boolean(shared || same?.sharedGranted);
    const includeShared = Boolean(shared || same?.includeShared);
    const fields = {
      ...account,
      connectedAt: same?.connectedAt ?? Date.now(),
      autoImport: mine?.autoImport ?? true,
      recordingsFolderId: same?.recordingsFolderId,
      subscriptionId: same?.subscriptionId,
      subscriptionExpiresAt: same?.subscriptionExpiresAt,
      clientState: same?.clientState,
      needsReconnect: undefined,
      sharedGranted: sharedGranted || undefined,
      channelsGranted: channelsGranted || undefined,
      includeShared: includeShared || undefined,
      sharedSince: includeShared
        ? same?.includeShared
          ? (same.sharedSince ?? Date.now())
          : Date.now()
        : undefined,
    };
    let connectionId: Id<"microsoftConnections">;
    if (mine) {
      await ctx.db.replace(mine._id, fields);
      connectionId = mine._id;
      // Another Microsoft account: the old one's channels are no longer watched.
      if (!same) await forgetChannels(ctx, mine._id);
    } else {
      connectionId = await ctx.db.insert("microsoftConnections", fields);
    }
    if (mine && !same && mine.subscriptionId) {
      await ctx.scheduler.runAfter(0, internal.microsoft.unwatch, {
        subscriptionId: mine.subscriptionId,
        refreshTokenCipher: mine.refreshTokenCipher,
      });
    }
    // Ask Microsoft to tell us about new files, and look for recordings straight away.
    await ctx.scheduler.runAfter(0, internal.microsoft.watch, { connectionId });
    return "connected";
  },
});

/** Finishes a Microsoft sign-in: trades the code for tokens, finds the account, saves it. */
export const finishLink = internalAction({
  args: { code: v.string(), state: v.string() },
  returns: v.string(),
  handler: async (ctx, args): Promise<string> => {
    const start = await ctx.runMutation(internal.microsoftLink.takeStart, { nonce: args.state });
    if (!start) return settingsUrl("expired");
    if (!ready()) return settingsUrl("not_ready");
    try {
      const token = await tokens(
        { grant_type: "authorization_code", code: args.code, redirect_uri: redirectUri() },
        { shared: start.shared, channels: start.channels },
      );
      if (!token) return settingsUrl("refused");
      const meResponse = await fetch(`${graphBase()}/me`, {
        headers: { authorization: `Bearer ${token.access_token}` },
      });
      if (!meResponse.ok) return settingsUrl("refused");
      const me = (await meResponse.json()) as {
        id?: string;
        displayName?: string;
        mail?: string | null;
        userPrincipalName?: string;
      };
      if (!me.id) return settingsUrl("refused");
      const email = me.mail || me.userPrincipalName || "";
      const result = await ctx.runMutation(internal.microsoftLink.saveConnection, {
        organizationId: start.organizationId,
        userId: start.userId,
        msUserId: me.id,
        msEmail: email,
        msName: me.displayName || email || "Microsoft account",
        accessTokenCipher: await encryptSecret(token.access_token),
        refreshTokenCipher: await encryptSecret(token.refresh_token),
        expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000,
        ...(start.shared ? { shared: true } : {}),
        ...(start.channels ? { channels: true } : {}),
      });
      if (result !== "connected") return settingsUrl(result);
      return settingsUrl(start.channels ? "channels" : start.shared ? "shared" : result);
    } catch {
      return settingsUrl("unreachable");
    }
  },
});

// Tokens.

export const connection = internalQuery({
  args: { connectionId: v.id("microsoftConnections") },
  handler: async (ctx, args) => await ctx.db.get(args.connectionId),
});

export const patchConnection = internalMutation({
  args: {
    connectionId: v.id("microsoftConnections"),
    fields: v.object({
      accessTokenCipher: v.optional(v.string()),
      refreshTokenCipher: v.optional(v.string()),
      expiresAt: v.optional(v.number()),
      recordingsFolderId: v.optional(v.string()),
      subscriptionId: v.optional(v.string()),
      subscriptionExpiresAt: v.optional(v.number()),
      clientState: v.optional(v.string()),
      needsReconnect: v.optional(v.boolean()),
      lastCheckedAt: v.optional(v.number()),
    }),
  },
  handler: async (ctx, { connectionId, fields }) => {
    if (await ctx.db.get(connectionId)) await ctx.db.patch(connectionId, fields);
  },
});

// Past recordings, by hand.

/** The connection a member made on a team, for the actions below. */
export const mine = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const row = await ctx.db
      .query("microsoftConnections")
      .withIndex("by_member", (q) =>
        q.eq("organizationId", args.organizationId).eq("userId", userId),
      )
      .unique();
    if (!row) {
      throw new ConvexError({
        code: "not_connected",
        message: "Connect your Microsoft account first.",
      });
    }
    const imports = await ctx.db
      .query("microsoftImports")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(500);
    return {
      row,
      brought: imports
        .filter((one) => one.status !== "failed")
        .map((one) => itemKey(one.itemId, one.driveId)),
    };
  },
});
