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

type AccountRow = { _id: string; userId: string };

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
    const now = Date.now();
    const tokens = {
      accessToken: args.accessToken,
      refreshToken: args.refreshToken,
      accessTokenExpiresAt: row.expiresAt ?? now,
      scope: DROPBOX_SCOPES.join(","),
      updatedAt: now,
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
      await ctx.runMutation(components.betterAuth.adapter.updateOne, {
        input: { model: "account", where: [{ field: "_id", value: existing._id }], update: tokens },
      });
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

async function moveDropbox(ctx: ActionCtx): Promise<number> {
  let cursor: string | null = null;
  let moved = 0;
  for (;;) {
    const page: { page: Doc<"dropboxConnections">[]; isDone: boolean; continueCursor: string } =
      await ctx.runQuery(internal.team.accountMoves.dropboxToMove, {
        paginationOpts: { numItems: PAGE, cursor },
      });
    for (const row of page.page) {
      const outcome = await ctx.runMutation(internal.team.accountMoves.placeDropbox, {
        connectionId: row._id,
        accessToken: await storedToken(ctx, await decryptSecret(row.accessTokenCipher!)),
        refreshToken: await storedToken(ctx, await decryptSecret(row.refreshTokenCipher!)),
      });
      if (outcome === "moved") moved++;
    }
    if (page.isDone) return moved;
    cursor = page.continueCursor;
  }
}

/** Moves every sign-in still in the old columns. Says how many moved, per service. */
export const run = internalAction({
  args: {},
  returns: v.object({ dropbox: v.number() }),
  handler: async (ctx) => ({ dropbox: await moveDropbox(ctx) }),
});
