import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from "../_generated/server";
import { storedToken } from "../integrations/linkedAccounts";
import { DROPBOX, DROPBOX_SCOPES } from "../lib/connectionProviders";
import { decryptSecret } from "../lib/crypto";

/**
 * Moves connected services' sign-ins from their own token columns onto the member's Better
 * Auth account (lib/accountTokens.ts), so nobody connects again. Runs after every deploy
 * to the live backend (.github/workflows/convex-live.yml) and does nothing once
 * everything has moved; the old columns go in a later change.
 */

const PAGE = 50;

export const dropboxToMove = internalQuery({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const page = await ctx.db.query("dropboxConnections").paginate(args.paginationOpts);
    return {
      ...page,
      page: page.page.filter((row) => !row.authAccountId && row.refreshTokenCipher),
    };
  },
});

type AccountRow = {
  _id: string;
  userId: string;
  accessToken?: string | null;
  updatedAt?: number;
};

/** Puts one Dropbox's tokens on its member's Better Auth account and points the row at it. */
export const placeDropbox = internalMutation({
  args: {
    connectionId: v.id("dropboxConnections"),
    accessToken: v.string(),
    refreshToken: v.string(),
  },
  returns: v.union(v.literal("moved"), v.literal("held_by_someone_else"), v.literal("gone")),
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.connectionId);
    if (!row || row.authAccountId) return "gone";
    // Stamped with when the row was connected, so a later sign-in's tokens win below.
    const tokens = {
      accessToken: args.accessToken,
      refreshToken: args.refreshToken,
      accessTokenExpiresAt: row.expiresAt ?? Date.now(),
      scope: DROPBOX_SCOPES.join(","),
      updatedAt: row.connectedAt,
    };
    const existing = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "account",
      where: [
        { field: "providerId", value: DROPBOX },
        { field: "accountId", value: row.accountId },
      ],
    })) as AccountRow | null;
    if (existing && existing.userId !== row.userId) {
      // The Dropbox is linked to another person's account: this member connects again.
      await ctx.db.patch(row._id, { needsReconnect: true });
      return "held_by_someone_else";
    }
    let authAccountId: string;
    if (existing) {
      // Tokens from a newer sign-in (the member connected again after the deploy) are
      // kept: this row's are older, and its refresh token may no longer work.
      const newer = !!existing.accessToken && (existing.updatedAt ?? 0) >= row.connectedAt;
      if (!newer) {
        await ctx.runMutation(components.betterAuth.adapter.updateOne, {
          input: {
            model: "account",
            where: [{ field: "_id", value: existing._id }],
            update: tokens,
          },
        });
      }
      authAccountId = existing._id;
    } else {
      const created = (await ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "account",
          data: {
            ...tokens,
            providerId: DROPBOX,
            accountId: row.accountId,
            userId: row.userId,
            createdAt: row.connectedAt,
          },
        },
      })) as AccountRow;
      authAccountId = created._id;
    }
    await ctx.db.patch(row._id, {
      authAccountId,
      accessTokenCipher: undefined,
      refreshTokenCipher: undefined,
      expiresAt: undefined,
    });
    return "moved";
  },
});

/** Marks a row whose sign-in could not be moved: its member connects again. */
export const markUnmoved = internalMutation({
  args: { connectionId: v.id("dropboxConnections") },
  handler: async (ctx, { connectionId }) => {
    const row = await ctx.db.get(connectionId);
    if (row && !row.authAccountId) await ctx.db.patch(row._id, { needsReconnect: true });
  },
});

type Moved = { moved: number; failed: number };

async function moveDropbox(ctx: ActionCtx): Promise<Moved> {
  let cursor: string | null = null;
  let moved = 0;
  let failed = 0;
  for (;;) {
    const page: { page: Doc<"dropboxConnections">[]; isDone: boolean; continueCursor: string } =
      await ctx.runQuery(internal.team.accountMoves.dropboxToMove, {
        paginationOpts: { numItems: PAGE, cursor },
      });
    for (const row of page.page) {
      // One row that cannot be moved (a token that no longer decrypts) must not stop the rest.
      try {
        const outcome = await ctx.runMutation(internal.team.accountMoves.placeDropbox, {
          connectionId: row._id,
          accessToken: await storedToken(ctx, await decryptSecret(row.accessTokenCipher!)),
          refreshToken: await storedToken(ctx, await decryptSecret(row.refreshTokenCipher!)),
        });
        if (outcome === "moved") moved++;
      } catch (error) {
        failed++;
        console.error(`Could not move Dropbox connection ${row._id}:`, error);
        await ctx.runMutation(internal.team.accountMoves.markUnmoved, { connectionId: row._id });
      }
    }
    if (page.isDone) return { moved, failed };
    cursor = page.continueCursor;
  }
}

/**
 * Moves every sign-in still in the old columns. Says how many moved, per service, and how
 * many could not be moved (their members connect again).
 */
export const run = internalAction({
  args: {},
  returns: v.object({ dropbox: v.number(), failed: v.number() }),
  handler: async (ctx) => {
    const dropbox = await moveDropbox(ctx);
    return { dropbox: dropbox.moved, failed: dropbox.failed };
  },
});
