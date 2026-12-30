import { v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";
import { accessTokenOf, newestAccountOf } from "./accountTokens";
import { googleUrls } from "./googleMeet";
import { googleReady } from "./googleOAuth";
import { GOOGLE_WORKSPACE } from "./linkProviders/shared";

/**
 * The Convex side of connecting a Google account, shared by Google Meet and Google Drive.
 * The member links Google to their own account with Better Auth (one linked account per
 * Google login, provider "google-workspace"), and each service's `attach` puts it on the
 * team in its own table: `googleMeetConnections` or `googleDriveConnections`.
 */

type ConnectionTable = "googleMeetConnections" | "googleDriveConnections";

/** What attaching hands to a service's `saveConnection`. */
export const googleConnectionArgs = {
  organizationId: v.string(),
  userId: v.string(),
  authAccountId: v.string(),
  googleUserId: v.string(),
  googleEmail: v.string(),
  googleName: v.string(),
};

/** A Google account being put on a team. */
export type GoogleConnection = { [key in keyof typeof googleConnectionArgs]: string };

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

/** The linked account a reconnect replaced, which may now be unused. */
export function replacedAccount(
  mine: { authAccountId?: string } | null,
  authAccountId: string,
): { replaced?: string } {
  return mine?.authAccountId && mine.authAccountId !== authAccountId
    ? { replaced: mine.authAccountId }
    : {};
}

/** Google no longer accepts the account's sign-in: stop asking, and say so in Settings. */
export async function markGoogleSignInLost(ctx: MutationCtx, connectionId: Id<ConnectionTable>) {
  const row = await ctx.db.get(connectionId);
  if (row && row.signInLostAt === undefined) {
    await ctx.db.patch(row._id, { signInLostAt: Date.now() });
  }
}

/** Google's scopes as Better Auth stores them (comma-separated) or Google sends them. */
export function scopeText(scope: string | null | undefined): string {
  return (scope ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .join(" ");
}

/** Who the linked Google account is, read with its own token. */
async function googleProfile(token: string) {
  const response = await fetch(googleUrls().userinfo, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  return (await response.json()) as { sub?: string; email?: string; name?: string };
}

/**
 * Puts the Google account the member linked most recently on the team, for one service.
 * Returns how it went, for Settings: "connected", "not_ready", "refused" (nothing
 * linked), "missing_access" (the member unticked what the service needs), "unreachable",
 * or the service's own refusal.
 */
export async function attachGoogle(
  ctx: ActionCtx,
  service: {
    organizationId: string;
    granted: (scope: string) => boolean;
    fallbackName: string;
    linker: () => Promise<{ userId: string }>;
    save: (args: GoogleConnection) => Promise<{ result: string; replaced?: string }>;
  },
): Promise<string> {
  const { userId } = await service.linker();
  if (!googleReady()) return "not_ready";
  const linked = await newestAccountOf(ctx, userId, GOOGLE_WORKSPACE);
  if (!linked) return "refused";
  const release = (authAccountId: string) =>
    ctx.scheduler.runAfter(0, internal.integrations.googleAccount.release, { authAccountId });
  if (!service.granted(scopeText(linked.scope))) {
    // Google lets people untick what the service needs: nothing is kept, Google is told
    // (unless the other Google service uses the account).
    await release(linked._id);
    return "missing_access";
  }
  let me: Awaited<ReturnType<typeof googleProfile>>;
  try {
    me = await googleProfile(await accessTokenOf(ctx, linked._id));
  } catch {
    return "unreachable";
  }
  if (!me) return "unreachable";
  const saved = await service.save({
    organizationId: service.organizationId,
    userId,
    authAccountId: linked._id,
    googleUserId: linked.accountId,
    googleEmail: me.email ?? "",
    googleName: me.name || me.email || service.fallbackName,
  });
  // The account replaced by a reconnect, or this one when the team refused it: each is
  // let go unless a Google service still uses it.
  const unused = saved.result === "connected" ? saved.replaced : linked._id;
  if (unused) await release(unused);
  return saved.result;
}
