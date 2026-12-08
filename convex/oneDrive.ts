import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  type MutationCtx,
  query,
  type QueryCtx,
} from "./_generated/server";
import { isMember, requireMember } from "./lib/teamAuthz";
import { decryptSecret, encryptSecret } from "./lib/crypto";
import { foldersOf, forgetFolders } from "./oneDriveFiles";

/**
 * OneDrive files. A member connects their own OneDrive from Settings, picks folders, and
 * the footage in them comes into the team's Library; automations can send finished files
 * back. It uses the dashboard's ONE Microsoft app (MICROSOFT_CLIENT_ID and
 * MICROSOFT_CLIENT_SECRET, the same app as Microsoft 365 recordings) and its
 * /microsoft/callback address, so nothing more is set up for it. A OneDrive connection is
 * kept apart from a Microsoft 365 one, so recordings and files switch on and off on
 * their own.
 */

/** A sign-in started from the OneDrive page must come back within this long. */
const START_TTL_MS = 15 * 60 * 1000;
/** An access token with less than this left is renewed before it is used. */
const RENEW_MS = 5 * 60 * 1000;

/**
 * What the dashboard asks Microsoft for: who you are, and reading and writing your own
 * files (to bring footage in and send finished clips back). Not Files.ReadWrite.All, which
 * people at most companies can no longer approve without their IT admin.
 */
export const ONEDRIVE_SCOPES = "offline_access User.Read Files.ReadWrite";

/** Marks a sign-in started from the OneDrive page, which comes back to /microsoft/callback. */
export const ONEDRIVE_STATE_PREFIX = "onedrive.";

export function loginBase(): string {
  return (process.env.MICROSOFT_LOGIN_URL ?? "https://login.microsoftonline.com/common").replace(
    /\/+$/,
    "",
  );
}

export function graphBase(): string {
  return (process.env.MICROSOFT_GRAPH_URL ?? "https://graph.microsoft.com/v1.0").replace(
    /\/+$/,
    "",
  );
}

/** Where Microsoft sends people back to: the same address as Microsoft 365's sign-in. */
export function redirectUri(): string {
  return `${(process.env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "")}/microsoft/callback`;
}

/** Whether this dashboard has a Microsoft app set up. */
export function ready(): boolean {
  return Boolean(process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET);
}

/** Back to the OneDrive page, saying how the sign-in went. */
export function settingsUrl(result: string): string {
  const base = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
  return `${base}/settings/integrations/onedrive?onedrive=${encodeURIComponent(result)}`;
}

function randomText(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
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
    if (!(await isMember(ctx, args.organizationId))) return null;
    const { userId } = await requireMember(ctx, args.organizationId);
    const connections = await ctx.db
      .query("oneDriveConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(50);
    const mine = connections.find((one) => one.userId === userId) ?? null;
    const others = [];
    for (const one of connections) {
      if (one.userId === userId) continue;
      const by = await ctx.runQuery(components.betterAuth.members.contact, { userId: one.userId });
      others.push({ name: one.name, memberName: by?.name ?? null });
    }
    const imports = await ctx.db
      .query("oneDriveImports")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(20);
    const sends = await ctx.db
      .query("oneDriveSends")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(10);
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
      imports: imports.map((one) => ({
        _id: one._id,
        name: one.name,
        path: one.path,
        status: one.status,
        error: one.error ?? null,
      })),
      sends: sends.map((one) => ({
        _id: one._id,
        name: one.name,
        automationName: one.automationName,
        folder: one.folder,
        oneDrivePath: one.oneDrivePath ?? null,
        webUrl: one.webUrl ?? null,
        size: one.size,
        offset: one.offset,
        status: one.status,
        error: one.error ?? null,
      })),
    };
  },
});

/** Starts a Microsoft sign-in from the OneDrive page and returns the address to open. */
export const startLink = mutation({
  args: { organizationId: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    if (!ready()) {
      throw new ConvexError({
        code: "not_ready",
        message: "OneDrive is not set up on this dashboard yet.",
      });
    }
    const nonce = randomText();
    await ctx.db.insert("oneDriveLinkStarts", {
      nonce,
      organizationId: args.organizationId,
      userId,
      createdAt: Date.now(),
    });
    const url = new URL(`${loginBase()}/oauth2/v2.0/authorize`);
    url.searchParams.set("client_id", process.env.MICROSOFT_CLIENT_ID!);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", redirectUri());
    url.searchParams.set("response_mode", "query");
    url.searchParams.set("scope", ONEDRIVE_SCOPES);
    url.searchParams.set("state", `${ONEDRIVE_STATE_PREFIX}${nonce}`);
    url.searchParams.set("prompt", "select_account");
    return url.toString();
  },
});

/** Whether new files in the caller's watched OneDrive folders come in by themselves. */
export const setAutoImport = mutation({
  args: { organizationId: v.string(), autoImport: v.boolean() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const mine = await findMine(ctx, args.organizationId, userId);
    if (!mine) {
      throw new ConvexError({ code: "not_connected", message: "Connect your OneDrive first." });
    }
    await ctx.db.patch(mine._id, { autoImport: args.autoImport });
    // Switched back on: what was added meanwhile comes in now, not at the next sweep.
    if (args.autoImport && !mine.autoImport) {
      await ctx.scheduler.runAfter(0, internal.oneDriveWatch.check, { connectionId: mine._id });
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
    await forget(ctx, mine);
  },
});

/** Removes a OneDrive connection and everything kept only for it. */
async function forget(ctx: MutationCtx, row: Doc<"oneDriveConnections">): Promise<void> {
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
  if (row.subscriptionId) {
    await ctx.scheduler.runAfter(0, internal.oneDriveWatch.unwatch, {
      subscriptionId: row.subscriptionId,
      refreshTokenCipher: row.refreshTokenCipher,
    });
  }
  await ctx.db.delete(row._id);
}

interface MicrosoftTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

/**
 * Writes why Microsoft refused a OneDrive step to the backend log: the step, the status and
 * Microsoft's own error code and description. Never tokens, codes or secrets.
 */
export function logRefusal(step: string, status: number, code?: string, description?: string) {
  console.warn(
    `OneDrive ${step} refused by Microsoft: ${status} ${code ?? "no error code"}: ${(description ?? "").slice(0, 300)}`,
  );
}

/** Trades a code or a refresh token for new tokens. Null when Microsoft refuses. */
export async function tokens(form: Record<string, string>): Promise<MicrosoftTokens | null> {
  const response = await fetch(`${loginBase()}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.MICROSOFT_CLIENT_ID ?? "",
      client_secret: process.env.MICROSOFT_CLIENT_SECRET ?? "",
      scope: ONEDRIVE_SCOPES,
      ...form,
    }).toString(),
  });
  const token = (await response.json().catch(() => ({}))) as Partial<MicrosoftTokens> & {
    error?: string;
    error_description?: string;
  };
  if (!response.ok || !token.access_token || !token.refresh_token) {
    logRefusal("token", response.status, token.error, token.error_description);
    return null;
  }
  return token as MicrosoftTokens;
}

// Signing in.

/** Uses up a started sign-in. Null when it is unknown or too old. */
export const takeStart = internalMutation({
  args: { nonce: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("oneDriveLinkStarts")
      .withIndex("by_nonce", (q) => q.eq("nonce", args.nonce))
      .unique();
    if (!row) return null;
    await ctx.db.delete(row._id);
    if (Date.now() - row.createdAt > START_TTL_MS) return null;
    return { organizationId: row.organizationId, userId: row.userId };
  },
});

/** Saves a OneDrive a member connected. Returns how it went, for the OneDrive page. */
export const saveConnection = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    msUserId: v.string(),
    email: v.string(),
    name: v.string(),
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
    // One OneDrive belongs to one team, so each file has one home.
    const elsewhere = await ctx.db
      .query("oneDriveConnections")
      .withIndex("by_ms_user", (q) => q.eq("msUserId", args.msUserId))
      .take(10);
    for (const one of elsewhere) {
      if (one.organizationId !== args.organizationId) return "taken";
      if (one.userId !== args.userId) return "taken_here";
    }
    const mine = await findMine(ctx, args.organizationId, args.userId);
    // The same account signing in again keeps what it had; another one starts over.
    if (mine && mine.msUserId === args.msUserId) {
      await ctx.db.patch(mine._id, { ...args, needsReconnect: undefined });
      return "connected";
    }
    if (mine) await forget(ctx, mine);
    await ctx.db.insert("oneDriveConnections", {
      ...args,
      connectedAt: Date.now(),
      autoImport: true,
    });
    return "connected";
  },
});

/** Finishes a OneDrive sign-in: trades the code for tokens, finds the account, saves it. */
export const finishLink = internalAction({
  args: { code: v.string(), nonce: v.string() },
  returns: v.string(),
  handler: async (ctx, args): Promise<string> => {
    const start = await ctx.runMutation(internal.oneDrive.takeStart, { nonce: args.nonce });
    if (!start) return settingsUrl("expired");
    if (!ready()) return settingsUrl("not_ready");
    try {
      const token = await tokens({
        grant_type: "authorization_code",
        code: args.code,
        redirect_uri: redirectUri(),
      });
      if (!token) return settingsUrl("refused");
      const meResponse = await fetch(`${graphBase()}/me`, {
        headers: { authorization: `Bearer ${token.access_token}` },
      });
      if (!meResponse.ok) {
        const body = (await meResponse.json().catch(() => ({}))) as {
          error?: { code?: string; message?: string };
        };
        logRefusal("profile", meResponse.status, body.error?.code, body.error?.message);
        return settingsUrl("refused");
      }
      const me = (await meResponse.json()) as {
        id?: string;
        displayName?: string;
        mail?: string | null;
        userPrincipalName?: string;
      };
      if (!me.id) return settingsUrl("refused");
      const email = me.mail || me.userPrincipalName || "";
      const result = await ctx.runMutation(internal.oneDrive.saveConnection, {
        organizationId: start.organizationId,
        userId: start.userId,
        msUserId: me.id,
        email,
        name: me.displayName || email || "Microsoft account",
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
  args: { connectionId: v.id("oneDriveConnections") },
  handler: async (ctx, args) => await ctx.db.get(args.connectionId),
});

export const patchConnection = internalMutation({
  args: {
    connectionId: v.id("oneDriveConnections"),
    fields: v.object({
      accessTokenCipher: v.optional(v.string()),
      refreshTokenCipher: v.optional(v.string()),
      expiresAt: v.optional(v.number()),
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
 * A working access token for a connected OneDrive, renewed when it runs low. Microsoft
 * may hand out a new refresh token each time, so the new one is kept.
 */
export async function accessTokenFor(
  ctx: ActionCtx,
  connectionId: Id<"oneDriveConnections">,
): Promise<string> {
  const row: Doc<"oneDriveConnections"> | null = await ctx.runQuery(internal.oneDrive.connection, {
    connectionId,
  });
  if (!row) throw new OneDriveSignInError("This OneDrive is no longer connected.");
  if (row.expiresAt - Date.now() > RENEW_MS) return await decryptSecret(row.accessTokenCipher);
  const token = await tokens({
    grant_type: "refresh_token",
    refresh_token: await decryptSecret(row.refreshTokenCipher),
  });
  if (!token) {
    await ctx.runMutation(internal.oneDrive.patchConnection, {
      connectionId,
      fields: { needsReconnect: true },
    });
    throw new OneDriveSignInError(
      "Microsoft no longer accepts this OneDrive's sign-in. Connect it again in Settings.",
    );
  }
  await ctx.runMutation(internal.oneDrive.patchConnection, {
    connectionId,
    fields: {
      accessTokenCipher: await encryptSecret(token.access_token),
      refreshTokenCipher: await encryptSecret(token.refresh_token),
      expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000,
    },
  });
  return token.access_token;
}
