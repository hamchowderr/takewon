import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { WithoutSystemFields } from "convex/server";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import type { MutationCtx } from "../_generated/server";
import { latestOnTeam, refuseAccount, requireConnection, spendLinkStart } from "../lib/connections";
import { encryptSecret } from "../lib/crypto";
import {} from "../lib/microsoft";
import {
  findMine,
  forgetChannels,
  graphBase,
  itemKey,
  ready,
  redirectUri,
  settingsUrl,
  tokens,
} from "../lib/microsoftGraph";

// Signing in.

/** Uses up a started sign-in. Null when it is unknown or too old. */
export const takeStart = internalMutation({
  args: { nonce: v.string() },
  handler: async (ctx, args) => {
    const row = await spendLinkStart(ctx, "microsoftLinkStarts", args.nonce);
    return (
      row && {
        organizationId: row.organizationId,
        userId: row.userId,
        shared: row.shared ?? false,
        channels: row.channels ?? false,
      }
    );
  },
});

type Connection = Doc<"microsoftConnections">;

/** What a sign-in keeps from the member's connection: all of it for the same account. */
export function keptFrom(mine: Connection | null, same: Connection | null, now: number) {
  return {
    connectedAt: same?.connectedAt ?? now,
    autoImport: mine?.autoImport ?? true,
    recordingsFolderId: same?.recordingsFolderId,
    subscriptionId: same?.subscriptionId,
    subscriptionExpiresAt: same?.subscriptionExpiresAt,
    clientState: same?.clientState,
  };
}

/**
 * What Microsoft lets takewon read: allowed on this sign-in or kept from the same
 * account's last one. Shared files count from when they were first included.
 */
export function grantsOf(
  asked: { shared?: boolean; channels?: boolean },
  same: Connection | null,
  now: number,
) {
  const sharedGranted = Boolean(asked.shared || same?.sharedGranted);
  const channelsGranted = Boolean(asked.channels || same?.channelsGranted);
  const includeShared = Boolean(asked.shared || same?.includeShared);
  const sharedSince = !includeShared
    ? undefined
    : same?.includeShared
      ? (same.sharedSince ?? now)
      : now;
  return {
    sharedGranted: sharedGranted || undefined,
    channelsGranted: channelsGranted || undefined,
    includeShared: includeShared || undefined,
    sharedSince,
  };
}

/**
 * Writes the connection over the member's old one, or adds it. Another Microsoft account
 * stops the old one's channels and its watch.
 */
async function storeConnection(
  ctx: MutationCtx,
  mine: Connection | null,
  same: Connection | null,
  fields: WithoutSystemFields<Connection>,
): Promise<Id<"microsoftConnections">> {
  if (!mine) return await ctx.db.insert("microsoftConnections", fields);
  await ctx.db.replace(mine._id, fields);
  if (!same) {
    await forgetChannels(ctx, mine._id);
    if (mine.subscriptionId) {
      await ctx.scheduler.runAfter(0, internal.integrations.microsoft.unwatch, {
        subscriptionId: mine.subscriptionId,
        refreshTokenCipher: mine.refreshTokenCipher,
      });
    }
  }
  return mine._id;
}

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
    const refused = await refuseAccount(
      ctx,
      args,
      await ctx.db
        .query("microsoftConnections")
        .withIndex("by_ms_user", (q) => q.eq("msUserId", args.msUserId))
        .take(10),
    );
    if (refused) return refused;
    const mine = await findMine(ctx, args.organizationId, args.userId);
    // The same account signing in again keeps its watch and folder; another starts over.
    const same = mine?.msUserId === args.msUserId ? mine : null;
    const { shared, channels, ...account } = args;
    const now = Date.now();
    const fields = {
      ...account,
      ...keptFrom(mine, same, now),
      needsReconnect: undefined,
      ...grantsOf({ shared, channels }, same, now),
    };
    const connectionId = await storeConnection(ctx, mine, same, fields);
    // Ask Microsoft to tell us about new files, and look for recordings straight away.
    await ctx.scheduler.runAfter(0, internal.integrations.microsoft.watch, { connectionId });
    return "connected";
  },
});

/** Finishes a Microsoft sign-in: trades the code for tokens, finds the account, saves it. */
export const finishLink = internalAction({
  args: { code: v.string(), state: v.string() },
  returns: v.string(),
  handler: async (ctx, args): Promise<string> => {
    const start = await ctx.runMutation(internal.integrations.microsoftLink.takeStart, {
      nonce: args.state,
    });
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
      const result = await ctx.runMutation(internal.integrations.microsoftLink.saveConnection, {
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
    const row = await requireConnection(ctx, "microsoftConnections", args.organizationId);
    const imports = await latestOnTeam(ctx, "microsoftImports", args.organizationId, 500);
    return {
      row,
      brought: imports
        .filter((one) => one.status !== "failed")
        .map((one) => itemKey(one.itemId, one.driveId)),
    };
  },
});
