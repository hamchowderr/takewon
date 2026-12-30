import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "../_generated/server";
import { forgetDropbox } from "../integrations/dropbox";
import { forgetGoogleDrive } from "../integrations/googleDrive";
import { forgetGoogleMeet } from "../integrations/googleMeet";
import { storedToken } from "../integrations/linkedAccounts";
import { forgetMicrosoft } from "../integrations/microsoft";
import { forgetOneDrive } from "../integrations/oneDrive";
import { forgetZoom } from "../integrations/zoom";
import { decryptSecret } from "../lib/crypto";
import { GOOGLE_DRIVE_SCOPES } from "../lib/googleDrive";
import { GOOGLE_MEET_SCOPES } from "../lib/googleMeet";
import { DROPBOX_SCOPES } from "../lib/linkProviders/dropbox";
import {
  DROPBOX,
  GOOGLE_WORKSPACE,
  MICROSOFT,
  ZOOM,
  ZOOM_ACCOUNT,
} from "../lib/linkProviders/shared";
import { ZOOM_ACCOUNT_SCOPES, ZOOM_SCOPES } from "../lib/zoomApp/app";
import { ONEDRIVE_SCOPES, scopesFor } from "../lib/microsoftScopes";

/**
 * Moves connected services' sign-ins from their own token columns onto the member's Better
 * Auth account (lib/accountTokens.ts), so nobody connects again. Runs after every deploy
 * to the live and preview backends (.github/workflows/convex-*.yml) and does nothing once
 * everything has moved; the old columns go in a later change.
 */

const PAGE = 50;

/** A row as the scopes see it; `_id` keeps rows without these fields assignable. */
type Granted = {
  _id: string;
  sharedGranted?: boolean;
  channelsGranted?: boolean;
  wholeAccount?: boolean;
};

/**
 * The tables whose sign-ins move, each with its Better Auth provider and the scopes the
 * row's sign-in was granted.
 */
const MOVES = {
  dropboxConnections: { providerId: DROPBOX, scopes: () => DROPBOX_SCOPES },
  googleMeetConnections: { providerId: GOOGLE_WORKSPACE, scopes: () => GOOGLE_MEET_SCOPES },
  googleDriveConnections: { providerId: GOOGLE_WORKSPACE, scopes: () => GOOGLE_DRIVE_SCOPES },
  microsoftConnections: {
    providerId: MICROSOFT,
    scopes: (row: Granted) =>
      scopesFor({ shared: row.sharedGranted, channels: row.channelsGranted }),
  },
  oneDriveConnections: { providerId: MICROSOFT, scopes: () => ONEDRIVE_SCOPES },
  // Each Zoom app is its own provider: a whole account's sign-in is the admin app's.
  zoomConnections: {
    providerId: (row: Granted) => (row.wholeAccount ? ZOOM_ACCOUNT : ZOOM),
    scopes: (row: Granted) => (row.wholeAccount ? ZOOM_ACCOUNT_SCOPES : ZOOM_SCOPES),
  },
} as const;

/** A move's provider for one row. */
function providerOf(move: (typeof MOVES)[Table], row: Granted): string {
  return typeof move.providerId === "string" ? move.providerId : move.providerId(row);
}
type Table = keyof typeof MOVES;
const table = v.union(...Object.keys(MOVES).map((name) => v.literal(name as Table)));

/** One page of a table's rows still holding their own sign-in. */
export const toMove = internalQuery({
  args: { table, paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const page = await ctx.db.query(args.table).paginate(args.paginationOpts);
    return {
      ...page,
      page: page.page
        .filter((row) => !row.authAccountId && row.refreshTokenCipher && row.accessTokenCipher)
        .map((row) => ({
          id: row._id as string,
          accessTokenCipher: row.accessTokenCipher!,
          refreshTokenCipher: row.refreshTokenCipher!,
        })),
    };
  },
});

type AccountRow = {
  _id: string;
  userId: string;
  scope?: string | null;
  accessToken?: string | null;
  updatedAt?: number;
};

/** The service's own id for the account a row signs in with. */
function accountIdOf(row: {
  accountId?: string;
  googleUserId?: string;
  msUserId?: string;
  zoomUserId?: string;
}) {
  return row.accountId ?? row.googleUserId ?? row.msUserId ?? row.zoomUserId ?? "";
}

/**
 * Puts a sign-in on the member's Better Auth account for the service, creating it when
 * missing and adding the row's scopes to it. Null when another person holds the account.
 * When the account already holds tokens from a newer sign-in (another row's, or the
 * member connecting again after the deploy), those are kept: the row's are older, and its
 * refresh token may no longer work. Google's grants include the earlier ones, so the
 * newest sign-in covers every row's scopes.
 */
async function placeOnAccount(
  ctx: MutationCtx,
  move: { providerId: string; scopes: readonly string[] },
  row: { accountId: string; userId: string; connectedAt: number; expiresAt?: number },
  tokens: { accessToken: string; refreshToken: string },
): Promise<string | null> {
  const existing = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
    model: "account",
    where: [
      { field: "providerId", value: move.providerId },
      { field: "accountId", value: row.accountId },
    ],
  })) as AccountRow | null;
  if (existing && existing.userId !== row.userId) return null;
  const scope = [
    ...new Set([...(existing?.scope ?? "").split(",").filter(Boolean), ...move.scopes]),
  ].join(",");
  // Stamped with when the row was connected, so the newest sign-in's tokens win.
  const update = {
    ...tokens,
    accessTokenExpiresAt: row.expiresAt ?? Date.now(),
    scope,
    updatedAt: row.connectedAt,
  };
  if (existing) {
    const newer = !!existing.accessToken && (existing.updatedAt ?? 0) >= row.connectedAt;
    await ctx.runMutation(components.betterAuth.adapter.updateOne, {
      input: {
        model: "account",
        where: [{ field: "_id", value: existing._id }],
        update: newer ? { scope } : update,
      },
    });
    return existing._id;
  }
  const created = (await ctx.runMutation(components.betterAuth.adapter.create, {
    input: {
      model: "account",
      data: {
        ...update,
        providerId: move.providerId,
        accountId: row.accountId,
        userId: row.userId,
        createdAt: row.connectedAt,
      },
    },
  })) as AccountRow;
  return created._id;
}

/** Moves one row's sign-in onto its member's Better Auth account and points the row at it. */
export const place = internalMutation({
  args: { table, id: v.string(), accessToken: v.string(), refreshToken: v.string() },
  returns: v.union(v.literal("moved"), v.literal("held_by_someone_else"), v.literal("gone")),
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId(args.table, args.id);
    const row = id ? await ctx.db.get(id) : null;
    if (!row || row.authAccountId) return "gone";
    const authAccountId = await placeOnAccount(
      ctx,
      { providerId: providerOf(MOVES[args.table], row), scopes: MOVES[args.table].scopes(row) },
      { ...row, accountId: accountIdOf(row) },
      { accessToken: args.accessToken, refreshToken: args.refreshToken },
    );
    if (!authAccountId) {
      // The account is linked to another person: this member connects again.
      await ctx.db.patch(row._id, lostSignIn(args.table));
      return "held_by_someone_else";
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

/** How each table says its sign-in no longer works. */
function lostSignIn(name: Table) {
  if (name === "googleMeetConnections" || name === "googleDriveConnections") {
    return { signInLostAt: Date.now() };
  }
  // A Zoom row has no such mark: it keeps its old sign-in, and with no linked account
  // its next use says to connect Zoom again.
  return name === "zoomConnections" ? {} : { needsReconnect: true };
}

/** Marks a row whose sign-in could not be moved: its member connects again. */
export const markUnmoved = internalMutation({
  args: { table, id: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId(args.table, args.id);
    const row = id ? await ctx.db.get(id) : null;
    if (row && !row.authAccountId) await ctx.db.patch(row._id, lostSignIn(args.table));
  },
});

type Moved = { moved: number; failed: number };

async function moveTable(ctx: ActionCtx, name: Table): Promise<Moved> {
  let cursor: string | null = null;
  let moved = 0;
  let failed = 0;
  for (;;) {
    const page: {
      page: { id: string; accessTokenCipher: string; refreshTokenCipher: string }[];
      isDone: boolean;
      continueCursor: string;
    } = await ctx.runQuery(internal.team.accountMoves.toMove, {
      table: name,
      paginationOpts: { numItems: PAGE, cursor },
    });
    for (const row of page.page) {
      // One row that cannot be moved (a token that no longer decrypts) must not stop the rest.
      try {
        const outcome = await ctx.runMutation(internal.team.accountMoves.place, {
          table: name,
          id: row.id,
          accessToken: await storedToken(ctx, await decryptSecret(row.accessTokenCipher)),
          refreshToken: await storedToken(ctx, await decryptSecret(row.refreshTokenCipher)),
        });
        if (outcome === "moved") moved++;
      } catch (error) {
        failed++;
        console.error(`Could not move ${name} row ${row.id}:`, error);
        await ctx.runMutation(internal.team.accountMoves.markUnmoved, { table: name, id: row.id });
      }
    }
    if (page.isDone) return { moved, failed };
    cursor = page.continueCursor;
  }
}

/**
 * Removes one page of a table's rows that still have no linked account once the moves are
 * done (held by another person, or not movable), with everything kept only for them, as
 * Disconnect does. Their members connect again.
 */
export const dropUnmoved = internalMutation({
  args: { table, paginationOpts: paginationOptsValidator },
  returns: v.object({ removed: v.number(), isDone: v.boolean(), continueCursor: v.string() }),
  handler: async (ctx, args) => {
    const page = await ctx.db.query(args.table).paginate(args.paginationOpts);
    let removed = 0;
    for (const row of page.page) {
      if (row.authAccountId) continue;
      await forgetRow(ctx, args.table, row._id);
      removed++;
    }
    return { removed, isDone: page.isDone, continueCursor: page.continueCursor };
  },
});

/** Removes one row the way its service's Disconnect does. */
async function forgetRow(ctx: MutationCtx, name: Table, id: string) {
  const row = await ctx.db.get(ctx.db.normalizeId(name, id)!);
  if (!row) return;
  switch (name) {
    case "dropboxConnections":
      return await forgetDropbox(ctx, row as Doc<"dropboxConnections">);
    case "googleMeetConnections":
      return await forgetGoogleMeet(ctx, row as Doc<"googleMeetConnections">);
    case "googleDriveConnections":
      return await forgetGoogleDrive(ctx, row as Doc<"googleDriveConnections">);
    case "microsoftConnections":
      return await forgetMicrosoft(ctx, row as Doc<"microsoftConnections">);
    case "oneDriveConnections":
      return await forgetOneDrive(ctx, row as Doc<"oneDriveConnections">);
    case "zoomConnections":
      return await forgetZoom(ctx, row as Doc<"zoomConnections">);
  }
}

async function dropTable(ctx: ActionCtx, name: Table): Promise<number> {
  let cursor: string | null = null;
  let removed = 0;
  for (;;) {
    const page: { removed: number; isDone: boolean; continueCursor: string } =
      await ctx.runMutation(internal.team.accountMoves.dropUnmoved, {
        table: name,
        paginationOpts: { numItems: PAGE, cursor },
      });
    removed += page.removed;
    if (page.isDone) return removed;
    cursor = page.continueCursor;
  }
}

/**
 * Moves every sign-in still in the old columns, then removes every row still without a
 * linked account. Says how many moved, per service, how many could not be moved, and how
 * many rows were removed (their members connect again).
 */
export const run = internalAction({
  args: {},
  returns: v.object({
    dropbox: v.number(),
    googleMeet: v.number(),
    googleDrive: v.number(),
    microsoft: v.number(),
    oneDrive: v.number(),
    zoom: v.number(),
    failed: v.number(),
    removed: v.number(),
  }),
  handler: async (ctx) => {
    const dropbox = await moveTable(ctx, "dropboxConnections");
    const googleMeet = await moveTable(ctx, "googleMeetConnections");
    const googleDrive = await moveTable(ctx, "googleDriveConnections");
    const microsoft = await moveTable(ctx, "microsoftConnections");
    const oneDrive = await moveTable(ctx, "oneDriveConnections");
    const zoom = await moveTable(ctx, "zoomConnections");
    const all = [dropbox, googleMeet, googleDrive, microsoft, oneDrive, zoom];
    let removed = 0;
    for (const name of Object.keys(MOVES) as Table[]) removed += await dropTable(ctx, name);
    console.log(`Removed ${removed} connections left without a linked account.`);
    return {
      dropbox: dropbox.moved,
      googleMeet: googleMeet.moved,
      googleDrive: googleDrive.moved,
      microsoft: microsoft.moved,
      oneDrive: oneDrive.moved,
      zoom: zoom.moved,
      failed: all.reduce((sum, one) => sum + one.failed, 0),
      removed,
    };
  },
});
