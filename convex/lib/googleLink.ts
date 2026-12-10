import { v } from "convex/values";
import { components } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";
import { finishGoogleSignIn, googleReady, type GoogleAccount } from "./googleOAuth";

/**
 * The Convex side of connecting a Google account, shared by Google Meet and Google Drive.
 * Each keeps its own tables with the same fields: `googleMeetConnections` and
 * `googleMeetLinkStarts`, `googleDriveConnections` and `googleDriveLinkStarts`.
 */

type ConnectionTable = "googleMeetConnections" | "googleDriveConnections";
type StartTable = "googleMeetLinkStarts" | "googleDriveLinkStarts";

/** How long a started sign-in can be finished. */
const START_TTL_MS = 15 * 60 * 1000;

/** What a finished sign-in hands to `saveConnection`. */
export const googleConnectionArgs = {
  organizationId: v.string(),
  userId: v.string(),
  googleUserId: v.string(),
  googleEmail: v.string(),
  googleName: v.string(),
  accessTokenCipher: v.string(),
  refreshTokenCipher: v.string(),
  expiresAt: v.number(),
};

/** What a renewed token hands to `saveTokens`. */
export const googleTokenArgs = {
  accessTokenCipher: v.string(),
  refreshTokenCipher: v.optional(v.string()),
  expiresAt: v.number(),
};

/** Uses up a started sign-in. Null when it is unknown or too old. */
export async function takeLinkStart(ctx: MutationCtx, table: StartTable, nonce: string) {
  const row = await ctx.db
    .query(table)
    .withIndex("by_nonce", (q) => q.eq("nonce", nonce))
    .unique();
  if (!row) return null;
  await ctx.db.delete(row._id);
  if (Date.now() - row.createdAt > START_TTL_MS) return null;
  return { organizationId: row.organizationId, userId: row.userId };
}

/**
 * Why this member cannot connect this Google account here, or null when they can. One
 * account belongs to one team and one member, so each file has one home.
 */
export async function googleAccountRefusal(
  ctx: QueryCtx,
  table: ConnectionTable,
  args: { organizationId: string; userId: string; googleUserId: string },
): Promise<"not_member" | "taken" | "taken_here" | null> {
  const role = await ctx.runQuery(components.betterAuth.members.roleFor, {
    userId: args.userId,
    organizationId: args.organizationId,
  });
  if (!role) return "not_member";
  const elsewhere = await ctx.db
    .query(table)
    .withIndex("by_google_user", (q) => q.eq("googleUserId", args.googleUserId))
    .take(10);
  for (const one of elsewhere) {
    if (one.organizationId !== args.organizationId) return "taken";
    if (one.userId !== args.userId) return "taken_here";
  }
  return null;
}

/** Everyone else on the team who connected an account, by name, for Settings. */
export async function connectedOthers(
  ctx: QueryCtx,
  connections: { userId: string; googleName: string }[],
  userId: string,
) {
  const others = [];
  for (const one of connections) {
    if (one.userId === userId) continue;
    const by = await ctx.runQuery(components.betterAuth.members.contact, { userId: one.userId });
    others.push({ googleName: one.googleName, memberName: by?.name ?? null });
  }
  return others;
}

/** Keeps a renewed token. A sign-in that works again is no longer lost. */
export async function saveGoogleTokens(
  ctx: MutationCtx,
  connectionId: Id<ConnectionTable>,
  {
    refreshTokenCipher,
    ...tokens
  }: { accessTokenCipher: string; refreshTokenCipher?: string; expiresAt: number },
) {
  if (!(await ctx.db.get(connectionId))) return;
  await ctx.db.patch(connectionId, {
    ...tokens,
    ...(refreshTokenCipher ? { refreshTokenCipher } : {}),
    signInLostAt: undefined,
  });
}

/** Google no longer accepts the account's sign-in: stop asking, and say so in Settings. */
export async function markGoogleSignInLost(ctx: MutationCtx, connectionId: Id<ConnectionTable>) {
  const row = await ctx.db.get(connectionId);
  if (row && row.signInLostAt === undefined) {
    await ctx.db.patch(row._id, { signInLostAt: Date.now() });
  }
}

/**
 * Finishes a Google sign-in: uses up the start, trades the code for tokens, finds the
 * account and saves it. Returns the Settings address to send the member back to.
 */
export async function finishGoogleLink(
  ctx: ActionCtx,
  link: {
    code: string;
    redirectUri: string;
    granted: (scope: string | undefined) => boolean;
    /** The account's name when Google gives none. */
    fallbackName: string;
    take: () => Promise<{ organizationId: string; userId: string } | null>;
    save: (
      account: Omit<GoogleAccount, "name"> & {
        organizationId: string;
        userId: string;
        googleName: string;
      },
    ) => Promise<string>;
    settingsUrl: (result: string) => string;
  },
): Promise<string> {
  const start = await link.take();
  if (!start) return link.settingsUrl("expired");
  if (!googleReady()) return link.settingsUrl("not_ready");
  try {
    const account = await finishGoogleSignIn(link.code, link.redirectUri, link.granted);
    if (typeof account === "string") return link.settingsUrl(account);
    const { name, ...signIn } = account;
    const result = await link.save({ ...start, ...signIn, googleName: name ?? link.fallbackName });
    return link.settingsUrl(result);
  } catch {
    return link.settingsUrl("unreachable");
  }
}
