import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  mutation,
  query,
} from "./_generated/server";
import { isMember, requireMember } from "./lib/authz";
import { decryptSecret, encryptSecret } from "./lib/crypto";
import { DRIVE_STATE_PREFIX, GOOGLE_DRIVE_SCOPES, grantedDrive } from "./lib/googleDrive";
import { googleUrls } from "./lib/googleMeet";
import { redirectUri } from "./googleMeet";

/**
 * Google Drive, both ways. It uses the dashboard's one Google app, the same as Google Meet
 * (GOOGLE_MEET_CLIENT_ID and GOOGLE_MEET_CLIENT_SECRET) and its return address, so hosted
 * teams connect with one click and nobody enters keys. Each member connects their own
 * Drive from Settings. A Drive sign-in's state starts with "drive.", which is how the
 * shared return address tells it from a Meet one.
 */

/** A Google sign-in started from Settings must come back within this long. */
const START_TTL_MS = 15 * 60 * 1000;
/** An access token with less than this left is renewed before it is used. */
const RENEW_MS = 5 * 60 * 1000;

/** Whether this dashboard has a Google app set up. */
/**
 * Google Drive stays hidden while GOOGLE_DRIVE_OFF is "true": a dashboard whose Google app is
 * still waiting for Google to approve the Drive scope keeps it out of sight until then.
 */
function hidden(): boolean {
  return process.env.GOOGLE_DRIVE_OFF === "true";
}

function ready(): boolean {
  return (
    !hidden() && Boolean(process.env.GOOGLE_MEET_CLIENT_ID && process.env.GOOGLE_MEET_CLIENT_SECRET)
  );
}

function clientFields() {
  return {
    client_id: process.env.GOOGLE_MEET_CLIENT_ID ?? "",
    client_secret: process.env.GOOGLE_MEET_CLIENT_SECRET ?? "",
  };
}

/** Back to Settings, saying how the Google Drive sign-in went. */
export function settingsUrl(result: string): string {
  const base = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
  return `${base}/settings/integrations/google-drive?drive=${encodeURIComponent(result)}`;
}

async function findMine(ctx: Pick<MutationCtx, "db">, organizationId: string, userId: string) {
  return await ctx.db
    .query("googleDriveConnections")
    .withIndex("by_member", (q) => q.eq("organizationId", organizationId).eq("userId", userId))
    .unique();
}

/** What Settings shows about Google Drive: the viewer's own Drive and the team's. */
export const forTeam = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    if (!(await isMember(ctx, args.organizationId))) return null;
    const { userId } = await requireMember(ctx, args.organizationId);
    const connections = await ctx.db
      .query("googleDriveConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(50);
    const mine = connections.find((one) => one.userId === userId) ?? null;
    const others = [];
    for (const one of connections) {
      if (one.userId === userId) continue;
      const by = await ctx.runQuery(components.betterAuth.members.contact, { userId: one.userId });
      others.push({ googleName: one.googleName, memberName: by?.name ?? null });
    }
    return {
      ready: ready(),
      hidden: hidden(),
      me: mine
        ? {
            googleName: mine.googleName,
            googleEmail: mine.googleEmail,
            connectedAt: mine.connectedAt,
            autoImport: mine.autoImport,
            signInLost: mine.signInLostAt !== undefined,
          }
        : null,
      others,
    };
  },
});

/** Starts a Google Drive sign-in from Settings and returns the address to open. */
export const startLink = mutation({
  args: { organizationId: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    if (!ready()) {
      throw new ConvexError({
        code: "not_ready",
        message: "Google Drive is not set up on this dashboard yet.",
      });
    }
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    await ctx.db.insert("googleDriveLinkStarts", {
      nonce,
      organizationId: args.organizationId,
      userId,
      createdAt: Date.now(),
    });
    const url = new URL(googleUrls().authorize);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", process.env.GOOGLE_MEET_CLIENT_ID!);
    url.searchParams.set("redirect_uri", redirectUri());
    url.searchParams.set("scope", GOOGLE_DRIVE_SCOPES.join(" "));
    // A refresh token, so files keep coming in with nobody signed in.
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("include_granted_scopes", "true");
    url.searchParams.set("state", `${DRIVE_STATE_PREFIX}${nonce}`);
    return url.toString();
  },
});

/** Forgets the caller's Google Drive on this team and tells Google. Files brought in stay. */
export const disconnect = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const mine = await findMine(ctx, args.organizationId, userId);
    if (!mine) return;
    await ctx.db.delete(mine._id);
    await ctx.scheduler.runAfter(0, internal.googleDrive.revoke, {
      tokenCipher: mine.refreshTokenCipher,
    });
  },
});

export const revoke = internalAction({
  args: { tokenCipher: v.string() },
  handler: async (_ctx, args) => {
    try {
      const token = await decryptSecret(args.tokenCipher);
      await fetch(googleUrls().revoke, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }).toString(),
      });
    } catch {
      // The person can also remove the app from their Google account's settings.
    }
  },
});

// Signing in.

/** Uses up a started sign-in. Null when it is unknown or too old. */
export const takeStart = internalMutation({
  args: { nonce: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("googleDriveLinkStarts")
      .withIndex("by_nonce", (q) => q.eq("nonce", args.nonce))
      .unique();
    if (!row) return null;
    await ctx.db.delete(row._id);
    if (Date.now() - row.createdAt > START_TTL_MS) return null;
    return { organizationId: row.organizationId, userId: row.userId };
  },
});

/** Saves a Google Drive a member connected. Returns how it went, for Settings. */
export const saveConnection = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    googleUserId: v.string(),
    googleEmail: v.string(),
    googleName: v.string(),
    accessTokenCipher: v.string(),
    refreshTokenCipher: v.string(),
    expiresAt: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const role = await ctx.runQuery(components.betterAuth.members.roleFor, {
      userId: args.userId,
      organizationId: args.organizationId,
    });
    if (!role) return "not_member";
    // One Drive belongs to one team, so each file has one home.
    const elsewhere = await ctx.db
      .query("googleDriveConnections")
      .withIndex("by_google_user", (q) => q.eq("googleUserId", args.googleUserId))
      .take(10);
    for (const one of elsewhere) {
      if (one.organizationId !== args.organizationId) return "taken";
      if (one.userId !== args.userId) return "taken_here";
    }
    const mine = await findMine(ctx, args.organizationId, args.userId);
    // The same Drive signing in again keeps its place; another one starts over.
    const same = mine?.googleUserId === args.googleUserId ? mine : null;
    const fields = {
      ...args,
      connectedAt: same?.connectedAt ?? Date.now(),
      autoImport: mine?.autoImport ?? true,
      ...(same?.changesToken ? { changesToken: same.changesToken } : {}),
    };
    if (mine) await ctx.db.replace(mine._id, fields);
    else await ctx.db.insert("googleDriveConnections", fields);
    return "connected";
  },
});

interface GoogleTokens {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
}

/**
 * Finishes a Google Drive sign-in: trades the code for tokens, finds the account, saves
 * it. `nonce` is the state without its "drive." start.
 */
export const finishLink = internalAction({
  args: { code: v.string(), nonce: v.string() },
  returns: v.string(),
  handler: async (ctx, args): Promise<string> => {
    const start = await ctx.runMutation(internal.googleDrive.takeStart, { nonce: args.nonce });
    if (!start) return settingsUrl("expired");
    if (!ready()) return settingsUrl("not_ready");
    try {
      const urls = googleUrls();
      const tokenResponse = await fetch(urls.token, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          ...clientFields(),
          grant_type: "authorization_code",
          code: args.code,
          redirect_uri: redirectUri(),
        }).toString(),
      });
      if (!tokenResponse.ok) return settingsUrl("refused");
      const token = (await tokenResponse.json()) as Partial<GoogleTokens>;
      if (!token.access_token || !token.refresh_token) return settingsUrl("refused");
      // Google lets people untick what the app asks for; without these it cannot work.
      if (!grantedDrive(token.scope)) {
        await ctx.runAction(internal.googleDrive.revoke, {
          tokenCipher: await encryptSecret(token.refresh_token),
        });
        return settingsUrl("missing_access");
      }
      const meResponse = await fetch(urls.userinfo, {
        headers: { authorization: `Bearer ${token.access_token}` },
      });
      if (!meResponse.ok) return settingsUrl("refused");
      const me = (await meResponse.json()) as { sub?: string; email?: string; name?: string };
      if (!me.sub) return settingsUrl("refused");
      const result = await ctx.runMutation(internal.googleDrive.saveConnection, {
        organizationId: start.organizationId,
        userId: start.userId,
        googleUserId: me.sub,
        googleEmail: me.email ?? "",
        googleName: me.name || me.email || "Google Drive",
        accessTokenCipher: await encryptSecret(token.access_token),
        refreshTokenCipher: await encryptSecret(token.refresh_token),
        expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000,
      });
      return settingsUrl(result);
    } catch {
      return settingsUrl("unreachable");
    }
  },
});

// Tokens.

export const connection = internalQuery({
  args: { connectionId: v.id("googleDriveConnections") },
  handler: async (ctx, args) => await ctx.db.get(args.connectionId),
});

export const saveTokens = internalMutation({
  args: {
    connectionId: v.id("googleDriveConnections"),
    accessTokenCipher: v.string(),
    refreshTokenCipher: v.optional(v.string()),
    expiresAt: v.number(),
  },
  handler: async (ctx, { connectionId, refreshTokenCipher, ...tokens }) => {
    if (!(await ctx.db.get(connectionId))) return;
    await ctx.db.patch(connectionId, {
      ...tokens,
      ...(refreshTokenCipher ? { refreshTokenCipher } : {}),
      signInLostAt: undefined,
    });
  },
});

/** Google no longer accepts the account's sign-in: stop asking, and say so in Settings. */
export const markSignInLost = internalMutation({
  args: { connectionId: v.id("googleDriveConnections") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.connectionId);
    if (row && row.signInLostAt === undefined) {
      await ctx.db.patch(row._id, { signInLostAt: Date.now() });
    }
  },
});

export class DriveSignInError extends Error {}

/**
 * A working access token for a connected Drive, renewed when it has less than `freshFor`
 * left. Google keeps the same refresh token unless it sends a new one.
 */
export async function accessTokenFor(
  ctx: ActionCtx,
  connectionId: Id<"googleDriveConnections">,
  freshFor = RENEW_MS,
): Promise<string> {
  const row: Doc<"googleDriveConnections"> | null = await ctx.runQuery(
    internal.googleDrive.connection,
    { connectionId },
  );
  if (!row) throw new DriveSignInError("This Google Drive is no longer connected.");
  if (row.expiresAt - Date.now() > freshFor) return await decryptSecret(row.accessTokenCipher);
  const response = await fetch(googleUrls().token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      ...clientFields(),
      grant_type: "refresh_token",
      refresh_token: await decryptSecret(row.refreshTokenCipher),
    }).toString(),
  });
  const token = (response.ok ? await response.json() : {}) as Partial<GoogleTokens>;
  if (!token.access_token) {
    // A 400 or 401 means the sign-in was taken back (or ran out); anything else may pass.
    if (response.status === 400 || response.status === 401) {
      await ctx.runMutation(internal.googleDrive.markSignInLost, { connectionId });
    }
    throw new DriveSignInError(
      "Google no longer accepts this account's sign-in. Connect Google Drive again in Settings.",
    );
  }
  await ctx.runMutation(internal.googleDrive.saveTokens, {
    connectionId,
    accessTokenCipher: await encryptSecret(token.access_token),
    ...(token.refresh_token
      ? { refreshTokenCipher: await encryptSecret(token.refresh_token) }
      : {}),
    expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000,
  });
  return token.access_token;
}
