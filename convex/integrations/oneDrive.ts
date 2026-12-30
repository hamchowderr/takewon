import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
  type ActionCtx,
  action,
  internalMutation,
  internalQuery,
  mutation,
  type MutationCtx,
  query,
  type QueryCtx,
} from "../_generated/server";
import { accessTokenOf, RenewalFailedError, SignInLostError } from "../lib/accountTokens";
import { requireMember } from "../lib/authz";
import {
  importShown,
  latestOnTeam,
  refuseAccount,
  requireConnection,
  sendShown,
  teamConnections,
} from "../lib/connections";
import { attachMicrosoft, grantsValidator } from "../lib/microsoftAttach";
import { foldersOf, forgetFolders } from "../lib/oneDriveFolders";

/**
 * OneDrive files. A member connects their own OneDrive from Settings, picks folders, and
 * the footage in them comes into the team's Library; automations can send finished files
 * back. It uses the dashboard's ONE Microsoft app (MICROSOFT_CLIENT_ID and
 * MICROSOFT_CLIENT_SECRET, the same app as Microsoft 365 recordings) and its
 * /microsoft/callback address, so nothing more is set up for it. A OneDrive connection is
 * kept apart from a Microsoft 365 one, so recordings and files switch on and off on
 * their own.
 */

export function graphBase(): string {
  return (process.env.MICROSOFT_GRAPH_URL ?? "https://graph.microsoft.com/v1.0").replace(
    /\/+$/,
    "",
  );
}

/** Whether this dashboard has a Microsoft app set up. */
export function ready(): boolean {
  return Boolean(process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET);
}

async function findMine(ctx: Pick<QueryCtx, "db">, organizationId: string, userId: string) {
  return await ctx.db
    .query("oneDriveConnections")
    .withIndex("by_member", (q) => q.eq("organizationId", organizationId).eq("userId", userId))
    .unique();
}

/** What the OneDrive page shows: the viewer's own OneDrive, and teammates' ones. */
export const forTeam = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const team = await teamConnections(ctx, "oneDriveConnections", args.organizationId, (one) => ({
      name: one.name,
    }));
    if (!team) return null;
    const { mine, others } = team;
    const imports = await latestOnTeam(ctx, "oneDriveImports", args.organizationId, 20);
    const sends = await latestOnTeam(ctx, "oneDriveSends", args.organizationId, 10);
    return {
      ready: ready(),
      me: mine
        ? {
            name: mine.name,
            email: mine.email,
            connectedAt: mine.connectedAt,
            autoImport: mine.autoImport,
            needsReconnect: mine.needsReconnect ?? false,
            folders: (await foldersOf(ctx, mine._id)).map((one) => ({
              _id: one._id,
              folderId: one.folderId,
              path: one.path,
            })),
          }
        : null,
      others,
      imports: imports.map(importShown),
      sends: sends.map((one) => ({
        ...sendShown(one),
        oneDrivePath: one.oneDrivePath ?? null,
        webUrl: one.webUrl ?? null,
      })),
    };
  },
});

/**
 * Back from Microsoft: puts the Microsoft account the member just linked to their own
 * account on this team for OneDrive. Returns how it went, for the OneDrive page.
 */
export const attach = action({
  args: { organizationId: v.string() },
  returns: v.string(),
  handler: async (ctx, args): Promise<string> =>
    await attachMicrosoft(ctx, {
      organizationId: args.organizationId,
      needs: (grants) => grants.oneDrive,
      linker: () => ctx.runQuery(internal.integrations.oneDrive.linker, args),
      save: (account) => ctx.runMutation(internal.integrations.oneDrive.saveConnection, account),
    }),
});

/** The member attaching a Microsoft account they linked. Throws for someone not on the team. */
export const linker = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => ({
    userId: (await requireMember(ctx, args.organizationId)).userId,
  }),
});

/** Whether new files in the caller's watched OneDrive folders come in by themselves. */
export const setAutoImport = mutation({
  args: { organizationId: v.string(), autoImport: v.boolean() },
  handler: async (ctx, args) => {
    const mine = await requireConnection(ctx, "oneDriveConnections", args.organizationId);
    await ctx.db.patch(mine._id, { autoImport: args.autoImport });
    // Switched back on: what was added meanwhile comes in now, not at the next sweep.
    if (args.autoImport && !mine.autoImport) {
      await ctx.scheduler.runAfter(0, internal.integrations.oneDriveWatch.check, {
        connectionId: mine._id,
      });
    }
  },
});

/** Forgets the caller's OneDrive on this team. Files brought in stay in the Library. */
export const disconnect = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const mine = await findMine(ctx, args.organizationId, userId);
    if (!mine) return;
    await forgetOneDrive(ctx, mine);
  },
});

/** Removes a OneDrive connection and everything kept only for it. */
export async function forgetOneDrive(
  ctx: MutationCtx,
  row: Doc<"oneDriveConnections">,
): Promise<void> {
  await forgetFolders(ctx, row._id);
  // Automations that sent files to it stop doing so.
  const automations = await ctx.db
    .query("automations")
    .withIndex("by_organization", (q) => q.eq("organizationId", row.organizationId))
    .take(500);
  for (const automation of automations) {
    if (automation.oneDriveSend?.connectionId === row._id) {
      await ctx.db.patch(automation._id, { oneDriveSend: undefined });
    }
  }
  await ctx.db.delete(row._id);
  // Microsoft is asked to stop watching the OneDrive, and the account is let go.
  if (row.authAccountId) {
    await ctx.scheduler.runAfter(0, internal.integrations.microsoftAccount.letGo, {
      authAccountId: row.authAccountId,
      ...(row.subscriptionId ? { subscriptionId: row.subscriptionId } : {}),
    });
  }
}

// Signing in.

/**
 * Puts a Microsoft account a member linked on the team for OneDrive. Returns how it went,
 * for the OneDrive page, and whether the connection now uses the account.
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
  handler: async (ctx, { grants, ...args }) => {
    // OneDrive needs only its own files, which attach already checked.
    if (!grants.oneDrive) return { result: "missing_access", kept: false };
    const refused = await refuseAccount(
      ctx,
      args,
      await ctx.db
        .query("oneDriveConnections")
        .withIndex("by_ms_user", (q) => q.eq("msUserId", args.msUserId))
        .take(10),
    );
    if (refused) return { result: refused, kept: false };
    const mine = await findMine(ctx, args.organizationId, args.userId);
    // The same account signing in again keeps what it had; another one starts over.
    if (mine && mine.msUserId === args.msUserId) {
      await ctx.db.patch(mine._id, { ...args, needsReconnect: undefined });
      return { result: "connected", kept: true };
    }
    if (mine) await forgetOneDrive(ctx, mine);
    await ctx.db.insert("oneDriveConnections", {
      ...args,
      connectedAt: Date.now(),
      autoImport: true,
    });
    return { result: "connected", kept: true };
  },
});

// Tokens.

export const connection = internalQuery({
  args: { connectionId: v.id("oneDriveConnections") },
  handler: async (ctx, args) => await ctx.db.get(args.connectionId),
});

export const patchConnection = internalMutation({
  args: {
    connectionId: v.id("oneDriveConnections"),
    fields: v.object({
      needsReconnect: v.optional(v.boolean()),
      lastCheckedAt: v.optional(v.number()),
      subscriptionId: v.optional(v.string()),
      subscriptionExpiresAt: v.optional(v.number()),
      clientState: v.optional(v.string()),
      deltaLink: v.optional(v.string()),
    }),
  },
  handler: async (ctx, { connectionId, fields }) => {
    if (await ctx.db.get(connectionId)) await ctx.db.patch(connectionId, fields);
  },
});

export class OneDriveSignInError extends Error {}

/**
 * A working access token for a connected OneDrive, renewed when it runs low. Better Auth
 * holds the sign-in (lib/microsoftAttach.ts).
 */
export async function accessTokenFor(
  ctx: ActionCtx,
  connectionId: Id<"oneDriveConnections">,
): Promise<string> {
  const row: Doc<"oneDriveConnections"> | null = await ctx.runQuery(
    internal.integrations.oneDrive.connection,
    { connectionId },
  );
  if (!row) throw new OneDriveSignInError("This OneDrive is no longer connected.");
  if (!row.authAccountId) {
    // Only between a deploy and its move of sign-ins (team/accountMoves.ts).
    throw new OneDriveSignInError("This OneDrive's sign-in is being moved. Try again in a minute.");
  }
  try {
    return await accessTokenOf(ctx, row.authAccountId);
  } catch (error) {
    if (error instanceof RenewalFailedError) {
      throw new OneDriveSignInError(error.message, { cause: error });
    }
    if (!(error instanceof SignInLostError)) throw error;
    await ctx.runMutation(internal.integrations.oneDrive.patchConnection, {
      connectionId,
      fields: { needsReconnect: true },
    });
    throw new OneDriveSignInError(
      "Microsoft no longer accepts this OneDrive's sign-in. Connect it again in Settings.",
    );
  }
}
