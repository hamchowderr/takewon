import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { WithoutSystemFields } from "convex/server";
import { internalMutation, internalQuery } from "../_generated/server";
import type { MutationCtx } from "../_generated/server";
import { requireMember } from "../lib/authz";
import { latestOnTeam, refuseAccount, requireConnection } from "../lib/connections";
import { findMine, forgetChannels, itemKey } from "../lib/microsoftGraph";
import { grantsValidator } from "../lib/microsoftAttach";
import type { grantsIn } from "../lib/microsoftScopes";

type MicrosoftGrants = ReturnType<typeof grantsIn>;

// Signing in.

/** The member attaching a Microsoft account they linked. Throws for someone not on the team. */
export const linker = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => ({
    userId: (await requireMember(ctx, args.organizationId)).userId,
  }),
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
 * What Microsoft lets takewon read, from what the linked account holds, and what to say.
 * A sign-in that newly allowed shared files switches them on, counted from now; one that
 * newly allowed Teams channels says to pick them. A first connection only records what
 * the account holds: shared files stay off until switched on.
 */
export function grantsOf(grants: MicrosoftGrants, same: Connection | null, now: number) {
  const newChannels = Boolean(same && grants.channels && !same.channelsGranted);
  const newShared = !newChannels && isNewShared(grants, same);
  const includeShared = newShared || same?.includeShared === true;
  return {
    result: newChannels ? "channels" : newShared ? "shared" : "connected",
    fields: {
      sharedGranted: kept(grants.shared, same?.sharedGranted),
      channelsGranted: kept(grants.channels, same?.channelsGranted),
      includeShared: includeShared || undefined,
      sharedSince: includeShared ? sharedSinceOf(same, now) : undefined,
    },
  };
}

/** Whether this sign-in of the same account first allowed shared files. */
function isNewShared(grants: MicrosoftGrants, same: Connection | null): boolean {
  return Boolean(same && grants.shared && !same.sharedGranted);
}

/** A grant the account holds now or held before; undefined when never. */
function kept(now: boolean, before: boolean | undefined): true | undefined {
  return now || before ? true : undefined;
}

/** When shared files started counting: kept while on, otherwise from now. */
function sharedSinceOf(same: Connection | null, now: number): number {
  return same?.includeShared ? (same.sharedSince ?? now) : now;
}

/**
 * Writes the connection over the member's old one, or adds it. Another Microsoft account
 * stops the old one's channels and its watch, and lets the old account go.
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
    if (mine.authAccountId && mine.authAccountId !== fields.authAccountId) {
      await ctx.scheduler.runAfter(0, internal.integrations.microsoftAccount.letGo, {
        authAccountId: mine.authAccountId,
        ...(mine.subscriptionId ? { subscriptionId: mine.subscriptionId } : {}),
      });
    }
  }
  return mine._id;
}

/**
 * Puts a Microsoft account a member linked on the team for recordings. Returns how it
 * went, for Settings, and whether the connection now uses the account.
 */
export const saveConnection = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    authAccountId: v.string(),
    msUserId: v.string(),
    email: v.string(),
    name: v.string(),
    grants: grantsValidator,
  },
  returns: v.object({ result: v.string(), kept: v.boolean() }),
  handler: async (ctx, args) => {
    const refused = await refuseAccount(
      ctx,
      args,
      await ctx.db
        .query("microsoftConnections")
        .withIndex("by_ms_user", (q) => q.eq("msUserId", args.msUserId))
        .take(10),
    );
    if (refused) return { result: refused, kept: false };
    const mine = await findMine(ctx, args.organizationId, args.userId);
    // The same account signing in again keeps its watch and folder; another starts over.
    const same = mine?.msUserId === args.msUserId ? mine : null;
    const now = Date.now();
    const granted = grantsOf(args.grants, same, now);
    const connectionId = await storeConnection(ctx, mine, same, {
      organizationId: args.organizationId,
      userId: args.userId,
      authAccountId: args.authAccountId,
      msUserId: args.msUserId,
      msEmail: args.email,
      msName: args.name,
      ...keptFrom(mine, same, now),
      ...granted.fields,
    });
    // Ask Microsoft to tell us about new files, and look for recordings straight away.
    await ctx.scheduler.runAfter(0, internal.integrations.microsoft.watch, { connectionId });
    return { result: granted.result, kept: true };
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
