import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "../_generated/server";
import { requireMember } from "../lib/authz";
import { refuseAccount, requireConnection } from "../lib/connections";
import { accessTokenOf, authAccount, forgetAccount } from "../lib/accountTokens";
import { apiBase, findMine, foldersOf, ready } from "../lib/dropboxApi";

// Connecting: the member links their Dropbox to their own account with Better Auth
// (lib/connectionProviders.ts), then Settings calls dropbox.attach, which puts it on the
// team here.

/** The member attaching a Dropbox they linked. Throws for someone not on the team. */
export const linker = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => (await requireMember(ctx, args.organizationId)).userId,
});

/** Puts a member's Dropbox on the team: the same Dropbox keeps its folders, another starts over. */
async function writeConnection(
  ctx: MutationCtx,
  mine: Doc<"dropboxConnections"> | null,
  args: Omit<Doc<"dropboxConnections">, "_id" | "_creationTime" | "connectedAt" | "autoImport">,
) {
  const same = mine?.accountId === args.accountId ? mine : null;
  const fields = {
    ...args,
    connectedAt: same?.connectedAt ?? Date.now(),
    autoImport: mine?.autoImport ?? true,
    needsReconnect: undefined,
  };
  if (!mine) {
    await ctx.db.insert("dropboxConnections", fields);
    return;
  }
  if (!same) {
    for (const folder of await foldersOf(ctx, mine._id)) await ctx.db.delete(folder._id);
  }
  await ctx.db.replace(mine._id, fields);
}

/** Saves a Dropbox a member connected. Returns how it went, for Settings. */
export const saveConnection = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    authAccountId: v.string(),
    accountId: v.string(),
    email: v.string(),
    name: v.string(),
    rootNamespaceId: v.optional(v.string()),
  },
  returns: v.object({ result: v.string(), replaced: v.optional(v.string()) }),
  handler: async (ctx, args) => {
    const refused = await refuseAccount(
      ctx,
      args,
      await ctx.db
        .query("dropboxConnections")
        .withIndex("by_account", (q) => q.eq("accountId", args.accountId))
        .take(10),
    );
    if (refused) return { result: refused };
    const mine = await findMine(ctx, args.organizationId, args.userId);
    await writeConnection(ctx, mine, args);
    // The account the team signed in with before, which may now be unused.
    const replaced =
      mine?.authAccountId && mine.authAccountId !== args.authAccountId
        ? mine.authAccountId
        : undefined;
    return { result: "connected", ...(replaced ? { replaced } : {}) };
  },
});

/** Whether any team's Dropbox still signs in with this account. */
export const accountInUse = internalQuery({
  args: { authAccountId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) =>
    (await ctx.db
      .query("dropboxConnections")
      .withIndex("by_auth_account", (q) => q.eq("authAccountId", args.authAccountId))
      .first()) !== null,
});

/**
 * Lets go of a linked Dropbox no team uses any more: tells Dropbox the dashboard no
 * longer needs the sign-in, and forgets the account.
 */
export const release = internalAction({
  args: { authAccountId: v.string() },
  handler: async (ctx, args) => {
    const inUse = await ctx.runQuery(internal.integrations.dropboxLink.accountInUse, args);
    if (inUse) return;
    if (!(await authAccount(ctx, args.authAccountId))) return;
    if (ready()) {
      try {
        const token = await accessTokenOf(ctx, args.authAccountId);
        await fetch(`${apiBase()}/2/auth/token/revoke`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}` },
        });
      } catch {
        // A sign-in nobody uses does no harm; Dropbox lists it under connected apps.
      }
    }
    await forgetAccount(ctx, args.authAccountId);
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
    const row = await requireConnection(ctx, "dropboxConnections", args.organizationId);
    return { row, folders: await foldersOf(ctx, row._id) };
  },
});
