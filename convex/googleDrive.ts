import { teamFolder } from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { isMember, requireMember } from "./lib/authz";
import { decryptSecret, encryptSecret } from "./lib/crypto";
import {
  DRIVE_ITEM_FIELDS,
  DRIVE_STATE_PREFIX,
  type DriveItem,
  FOLDER_MIME,
  GOOGLE_DRIVE_SCOPES,
  grantedDrive,
  isDriveId,
  type PickedDriveFile,
  pickDriveFile,
} from "./lib/googleDrive";
import { googleUrls } from "./lib/googleMeet";
import { addUploadToLibrary } from "./lib/library";
import { enqueueJob } from "./lib/queue";
import { freeUploadKey } from "./lib/uploadKeys";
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
function ready(): boolean {
  return Boolean(process.env.GOOGLE_MEET_CLIENT_ID && process.env.GOOGLE_MEET_CLIENT_SECRET);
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

async function findMine(ctx: Pick<QueryCtx, "db">, organizationId: string, userId: string) {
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
    const imports = await ctx.db
      .query("googleDriveImports")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(20);
    return {
      ready: ready(),
      me: mine
        ? {
            googleName: mine.googleName,
            googleEmail: mine.googleEmail,
            connectedAt: mine.connectedAt,
            autoImport: mine.autoImport,
            signInLost: mine.signInLostAt !== undefined,
            folders: (await foldersOf(ctx, mine._id)).map((one) => ({
              _id: one._id,
              folderId: one.folderId,
              name: one.name,
            })),
            lastScan: mine.lastScan
              ? { folders: mine.lastScan.folders, partial: mine.lastScan.partial }
              : null,
          }
        : null,
      others,
      imports: imports.map((one) => ({
        _id: one._id,
        name: one.name,
        status: one.status,
        error: one.error ?? null,
      })),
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
    for (const folder of await foldersOf(ctx, mine._id)) await ctx.db.delete(folder._id);
    // Automations that sent files to this Drive stop doing so.
    const automations = await ctx.db
      .query("automations")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(500);
    for (const automation of automations) {
      if (automation.googleDriveSend?.connectionId === mine._id) {
        await ctx.db.patch(automation._id, { googleDriveSend: undefined });
      }
    }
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
    if (mine) {
      if (!same) {
        for (const folder of await foldersOf(ctx, mine._id)) await ctx.db.delete(folder._id);
      }
      await ctx.db.replace(mine._id, fields);
    }
    const connectionId = mine
      ? mine._id
      : await ctx.db.insert("googleDriveConnections", fields);
    await ctx.scheduler.runAfter(0, internal.googleDrive.scanLater, { connectionId });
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

// Reading Drive.

/** How many items each request to Drive asks for (Drive's most for files.list). */
const DRIVE_PAGE = 1000;
/** A scan reads at most this many pages, so a huge Drive still answers in time. */
const SCAN_PAGES = 30;
/** How many folders a scan lists, the fullest first. */
const MAX_SCAN_FOLDERS = 300;
/** At most this many folders are watched per member. */
const MAX_FOLDERS = 100;
/** How many folders one press can bring in. */
const MAX_PULL_FOLDERS = 50;
/** At most this many files are brought over in one press. */
const MAX_BRING = 500;
/** A check reads at most this many pages of changes; the rest wait for the next one. */
const CHANGE_PAGES = 10;
/**
 * The toolkit may hold a job in its queue before it fetches the file, so the sign-in it is
 * handed must have most of Google's hour left.
 */
const DOWNLOAD_FRESH_MS = 50 * 60 * 1000;

/** Files that are videos, sounds or pictures. Drive filters by type before paging. */
const MEDIA_QUERY =
  "trashed = false and (mimeType contains 'video/' or mimeType contains 'audio/' or mimeType contains 'image/')";

/**
 * A scan reads videos, sounds and pictures as three lists side by side, since Drive pages
 * one list at a time and a big Drive takes many pages.
 */
const MEDIA_KINDS = ["video", "audio", "image"] as const;

function kindQuery(kind: (typeof MEDIA_KINDS)[number]): string {
  return `trashed = false and mimeType contains '${kind}/'`;
}

/** Files on shared drives the member can reach count too. */
const ALL_DRIVES = { supportsAllDrives: "true", includeItemsFromAllDrives: "true" };

class DriveRefused extends Error {
  constructor(readonly status: number) {
    super(`Google Drive answered HTTP ${status}.`);
  }
}

async function driveGet<T>(token: string, path: string, params: Record<string, string>) {
  const url = new URL(`${googleUrls().drive}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) throw new DriveRefused(response.status);
  return (await response.json()) as T;
}

interface FilesPage {
  files?: DriveItem[];
  nextPageToken?: string;
}

/** Every page of a files.list query, up to `pages` pages. */
async function listAll(
  token: string,
  q: string,
  fields: string,
  pages: number,
): Promise<{ items: DriveItem[]; partial: boolean }> {
  const items: DriveItem[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < pages; page++) {
    const body = await driveGet<FilesPage>(token, "files", {
      q,
      pageSize: String(DRIVE_PAGE),
      fields: `nextPageToken,files(${fields})`,
      ...ALL_DRIVES,
      ...(pageToken ? { pageToken } : {}),
    });
    items.push(...(body.files ?? []));
    pageToken = body.nextPageToken;
    if (!pageToken) return { items, partial: false };
  }
  return { items, partial: true };
}

export const mine = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const row = await findMine(ctx, args.organizationId, userId);
    if (!row) {
      throw new ConvexError({ code: "not_connected", message: "Connect your Google Drive first." });
    }
    return { row, folders: await foldersOf(ctx, row._id) };
  },
});

type Mine = { row: Doc<"googleDriveConnections">; folders: Doc<"googleDriveFolders">[] };

async function foldersOf(ctx: Pick<QueryCtx, "db">, connectionId: Id<"googleDriveConnections">) {
  return await ctx.db
    .query("googleDriveFolders")
    .withIndex("by_connection", (q) => q.eq("connectionId", connectionId))
    .take(MAX_FOLDERS);
}

async function signedIn(ctx: ActionCtx, row: Doc<"googleDriveConnections">): Promise<string> {
  try {
    return await accessTokenFor(ctx, row._id);
  } catch (error) {
    throw new ConvexError({ code: "drive_sign_in", message: (error as Error).message });
  }
}

function refusedMessage(error: unknown, what: string): string {
  return error instanceof DriveRefused
    ? `Google Drive did not list ${what} (HTTP ${error.status}).`
    : "Google Drive could not be reached.";
}

export interface DriveMediaFolder {
  folderId: string;
  name: string;
  /** Videos, sounds and pictures right in this folder. */
  files: number;
  /** Of those, how many are not in Uploads yet. */
  fresh: number;
  watched: boolean;
}

type ScannedFolder = Omit<DriveMediaFolder, "watched">;

/**
 * Reads the member's whole Drive (shared drives too) and lists every folder that has
 * videos, sounds or pictures right in it, with how many and how many are new to Uploads.
 */
async function readDrive(
  ctx: ActionCtx,
  row: Doc<"googleDriveConnections">,
): Promise<{ folders: ScannedFolder[]; partial: boolean }> {
  const done = await ctx.runQuery(internal.googleDrive.brought, {
    organizationId: row.organizationId,
  });
  const files = new Set(done.files);
  const hashes = new Set(done.hashes);
  const token = await signedIn(ctx, row);
  let lists: { items: DriveItem[]; partial: boolean }[];
  let folders: DriveItem[];
  try {
    const [folderList, ...mediaLists] = await Promise.all([
      listAll(token, `mimeType = '${FOLDER_MIME}' and trashed = false`, "id,name", 10),
      ...MEDIA_KINDS.map((kind) => listAll(token, kindQuery(kind), DRIVE_ITEM_FIELDS, SCAN_PAGES)),
    ]);
    folders = folderList.items;
    lists = mediaLists;
  } catch (error) {
    throw new ConvexError({
      code: "drive_refused",
      message: refusedMessage(error, "your files"),
    });
  }
  const names = new Map(folders.map((one) => [one.id ?? "", one.name ?? ""]));
  const counts = new Map<string, ScannedFolder>();
  for (const item of lists.flatMap((list) => list.items)) {
    const picked = pickDriveFile(item);
    // A file shared with the member but not in any of their folders has no folder here.
    const folderId = picked?.parents[0];
    if (!picked || !folderId) continue;
    const row = counts.get(folderId) ?? {
      folderId,
      name: names.get(folderId) || "My Drive",
      files: 0,
      fresh: 0,
    };
    row.files++;
    const isIn =
      files.has(`${picked.fileId}:${picked.contentHash}`) ||
      (picked.contentHash !== "" && hashes.has(picked.contentHash));
    if (!isIn) row.fresh++;
    counts.set(folderId, row);
  }
  return {
    folders: [...counts.values()]
      .sort((a, b) => b.files - a.files || a.name.localeCompare(b.name))
      .slice(0, MAX_SCAN_FOLDERS),
    partial: lists.some((list) => list.partial),
  };
}

const scannedFolder = v.object({
  folderId: v.string(),
  name: v.string(),
  files: v.number(),
  fresh: v.number(),
});

/** Keeps the last scan, so the folder list shows straight away next time. */
export const saveScan = internalMutation({
  args: {
    connectionId: v.id("googleDriveConnections"),
    folders: v.array(scannedFolder),
    partial: v.boolean(),
  },
  handler: async (ctx, { connectionId, folders, partial }) => {
    if (!(await ctx.db.get(connectionId))) return;
    await ctx.db.patch(connectionId, { lastScan: { at: Date.now(), folders, partial } });
  },
});

/** Reads the caller's Drive again, keeps the result and returns it. */
export const scan = action({
  args: { organizationId: v.string() },
  handler: async (ctx, args): Promise<{ folders: DriveMediaFolder[]; partial: boolean }> => {
    const found: Mine = await ctx.runQuery(internal.googleDrive.mine, {
      organizationId: args.organizationId,
    });
    const result = await readDrive(ctx, found.row);
    await ctx.runMutation(internal.googleDrive.saveScan, {
      connectionId: found.row._id,
      ...result,
    });
    const watched = new Set(found.folders.map((one) => one.folderId));
    return {
      folders: result.folders.map((one) => ({ ...one, watched: watched.has(one.folderId) })),
      partial: result.partial,
    };
  },
});

/** Scans a Drive that has just been connected, so the folder list is ready when opened. */
export const scanLater = internalAction({
  args: { connectionId: v.id("googleDriveConnections") },
  handler: async (ctx, args) => {
    const row = await ctx.runQuery(internal.googleDrive.connection, args);
    if (!row) return;
    try {
      const result = await readDrive(ctx, row);
      await ctx.runMutation(internal.googleDrive.saveScan, { connectionId: row._id, ...result });
    } catch (error) {
      // Opening the Folders tab scans again and shows the reason.
      console.warn("Google Drive scan after connecting failed", (error as Error).message);
    }
  },
});

export const saveFolder = internalMutation({
  args: { connectionId: v.id("googleDriveConnections"), folderId: v.string(), name: v.string() },
  handler: async (ctx, args) => {
    const connection = await ctx.db.get(args.connectionId);
    if (!connection) return;
    const folders = await foldersOf(ctx, connection._id);
    if (folders.some((one) => one.folderId === args.folderId)) return;
    if (folders.length >= MAX_FOLDERS) {
      throw new ConvexError({
        code: "too_many",
        message: `You can watch up to ${MAX_FOLDERS} folders. Stop watching one first.`,
      });
    }
    await ctx.db.insert("googleDriveFolders", {
      organizationId: connection.organizationId,
      connectionId: connection._id,
      folderId: args.folderId,
      name: args.name,
      addedAt: Date.now(),
    });
  },
});

export const saveChangesToken = internalMutation({
  args: { connectionId: v.id("googleDriveConnections"), changesToken: v.string() },
  handler: async (ctx, args) => {
    if (await ctx.db.get(args.connectionId)) {
      await ctx.db.patch(args.connectionId, {
        changesToken: args.changesToken,
        lastCheckedAt: Date.now(),
      });
    }
  },
});

/** Where Drive's list of changes starts now: files added after this are found by checks. */
async function startToken(token: string): Promise<string> {
  const body = await driveGet<{ startPageToken?: string }>(token, "changes/startPageToken", {
    supportsAllDrives: "true",
  });
  if (!body.startPageToken) throw new DriveRefused(500);
  return body.startPageToken;
}

/**
 * The one button: watches each ticked folder (the files right in it, as the scan counted
 * them) and brings in what is already there and not in Uploads yet.
 */
export const pullIn = action({
  args: { organizationId: v.string(), folderIds: v.array(v.string()) },
  handler: async (ctx, args): Promise<{ watching: number; started: number; more: boolean }> => {
    if (args.folderIds.length > MAX_PULL_FOLDERS) {
      throw new ConvexError({
        code: "too_many",
        message: `Pick up to ${MAX_PULL_FOLDERS} folders at a time.`,
      });
    }
    const found: Mine = await ctx.runQuery(internal.googleDrive.mine, {
      organizationId: args.organizationId,
    });
    const token = await signedIn(ctx, found.row);
    // From here on, new files are found through Drive's changes; what is there now is
    // brought in below.
    if (!found.row.changesToken) {
      await ctx.runMutation(internal.googleDrive.saveChangesToken, {
        connectionId: found.row._id,
        changesToken: await startToken(token).catch(() => {
          throw new ConvexError({
            code: "drive_refused",
            message: "Google Drive could not be reached.",
          });
        }),
      });
    }
    let watching = 0;
    let started = 0;
    let more = false;
    for (const folderId of args.folderIds) {
      if (!isDriveId(folderId)) continue;
      // Each folder is looked up in Drive again rather than taken on trust.
      let folder: DriveItem;
      try {
        folder = await driveGet<DriveItem>(token, `files/${folderId}`, {
          fields: "id,name,mimeType,trashed",
          supportsAllDrives: "true",
        });
      } catch {
        folder = {};
      }
      if (folder.mimeType !== FOLDER_MIME || folder.trashed) {
        throw new ConvexError({
          code: "not_found",
          message: "That folder is not in your Google Drive any more.",
        });
      }
      await ctx.runMutation(internal.googleDrive.saveFolder, {
        connectionId: found.row._id,
        folderId,
        name: folder.name || "My Drive",
      });
      watching++;
      let inFolder: DriveItem[];
      try {
        inFolder = (
          await listAll(token, `'${folderId}' in parents and ${MEDIA_QUERY}`, DRIVE_ITEM_FIELDS, 5)
        ).items;
      } catch (error) {
        throw new ConvexError({
          code: "drive_refused",
          message: refusedMessage(error, folder.name ?? "that folder"),
        });
      }
      for (const item of inFolder) {
        const file = pickDriveFile(item);
        if (!file) continue;
        if (started >= MAX_BRING) {
          more = true;
          break;
        }
        const outcome = await ctx.runMutation(internal.googleDrive.startImport, {
          connectionId: found.row._id,
          file: fileArgs(file),
        });
        if (outcome === "no_toolkit") {
          throw new ConvexError({
            code: "no_toolkit",
            message: "Connect your toolkit first, so there is somewhere for files to go.",
          });
        }
        if (outcome === "started") started++;
      }
    }
    return { watching, started, more };
  },
});

/** Stops watching one folder. What came in from it stays. */
export const removeFolder = mutation({
  args: { folderId: v.id("googleDriveFolders") },
  handler: async (ctx, args) => {
    const folder = await ctx.db.get(args.folderId);
    if (!folder) return;
    const { userId } = await requireMember(ctx, folder.organizationId);
    const connection = await ctx.db.get(folder.connectionId);
    if (!connection || connection.userId !== userId) {
      throw new ConvexError({ code: "forbidden", message: "That folder is someone else's." });
    }
    await ctx.db.delete(folder._id);
  },
});

/** Whether new files in the caller's watched folders come in by themselves. */
export const setAutoImport = mutation({
  args: { organizationId: v.string(), autoImport: v.boolean() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const row = await findMine(ctx, args.organizationId, userId);
    if (!row) {
      throw new ConvexError({ code: "not_connected", message: "Connect your Google Drive first." });
    }
    // Switched back on: from now, not everything added while it was off. The next check
    // starts Drive's changes afresh.
    await ctx.db.patch(row._id, {
      autoImport: args.autoImport,
      ...(args.autoImport && !row.autoImport ? { changesToken: undefined } : {}),
    });
  },
});

// Watching.

interface ChangesPage {
  changes?: { fileId?: string; removed?: boolean; file?: DriveItem }[];
  nextPageToken?: string;
  newStartPageToken?: string;
}

export const watchedFolders = internalQuery({
  args: { connectionId: v.id("googleDriveConnections") },
  handler: async (ctx, args) => await foldersOf(ctx, args.connectionId),
});

/**
 * Reads Drive's changes since the last check and brings in each new or changed video,
 * sound or picture sitting right in a watched folder.
 */
export const check = internalAction({
  args: { connectionId: v.id("googleDriveConnections") },
  handler: async (ctx, args) => {
    if (!ready()) return;
    const row = await ctx.runQuery(internal.googleDrive.connection, args);
    if (!row || row.signInLostAt !== undefined || !row.autoImport) return;
    const folders = await ctx.runQuery(internal.googleDrive.watchedFolders, args);
    if (folders.length === 0) return;
    let token: string;
    try {
      token = await accessTokenFor(ctx, row._id);
    } catch {
      return;
    }
    try {
      if (!row.changesToken) {
        await ctx.runMutation(internal.googleDrive.saveChangesToken, {
          connectionId: row._id,
          changesToken: await startToken(token),
        });
        return;
      }
      const watched = new Set(folders.map((one) => one.folderId));
      let pageToken = row.changesToken;
      for (let page = 0; page < CHANGE_PAGES; page++) {
        const body = await driveGet<ChangesPage>(token, "changes", {
          pageToken,
          pageSize: String(DRIVE_PAGE),
          spaces: "drive",
          fields: `nextPageToken,newStartPageToken,changes(fileId,removed,file(${DRIVE_ITEM_FIELDS}))`,
          ...ALL_DRIVES,
        });
        for (const change of body.changes ?? []) {
          if (change.removed || !change.file) continue;
          const file = pickDriveFile(change.file);
          if (!file || !file.parents.some((one) => watched.has(one))) continue;
          await ctx.runMutation(internal.googleDrive.startImport, {
            connectionId: row._id,
            file: fileArgs(file),
          });
        }
        const next = body.nextPageToken ?? body.newStartPageToken;
        if (next) {
          pageToken = next;
          await ctx.runMutation(internal.googleDrive.saveChangesToken, {
            connectionId: row._id,
            changesToken: next,
          });
        }
        if (!body.nextPageToken) break;
      }
    } catch {
      // Drive out of reach: the next check starts from the same place.
    }
  },
});

export const watching = internalQuery({
  args: {},
  handler: async (ctx) => await ctx.db.query("googleDriveConnections").take(500),
});

/** Every few minutes: each connected Drive with watched folders is checked for new files. */
export const sweep = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!ready()) return;
    for (const row of await ctx.runQuery(internal.googleDrive.watching, {})) {
      if (row.signInLostAt !== undefined || !row.autoImport) continue;
      await ctx.scheduler.runAfter(0, internal.googleDrive.check, { connectionId: row._id });
    }
  },
});

// Bringing a file in.

const fileValidator = v.object({
  fileId: v.string(),
  name: v.string(),
  size: v.number(),
  contentHash: v.string(),
  contentType: v.string(),
  modifiedAt: v.number(),
});

function fileArgs(file: PickedDriveFile) {
  const { fileId, name, size, contentHash, contentType, modifiedAt } = file;
  return { fileId, name, size, contentHash, contentType, modifiedAt };
}

type StartOutcome = "started" | "already" | "duplicate" | "no_toolkit" | "gone";

/** Where the toolkit fetches a Drive file from, with the member's sign-in as a header. */
function downloadUrl(fileId: string): string {
  return `${googleUrls().drive}/files/${fileId}?alt=media&supportsAllDrives=true`;
}

/**
 * Starts bringing one file in: records an upload on its way, and has the toolkit stream
 * the file from Drive into the team's folder. A file already in (the same file, or the very
 * same contents from another folder or teammate) is left alone; one that failed is tried
 * again; a changed file comes in as a new upload.
 */
export const startImport = internalMutation({
  args: { connectionId: v.id("googleDriveConnections"), file: fileValidator },
  handler: async (ctx, args): Promise<StartOutcome> => {
    const connection = await ctx.db.get(args.connectionId);
    if (!connection) return "gone";
    const { organizationId } = connection;
    const { file } = args;
    if (!isDriveId(file.fileId)) return "gone";
    const before = (
      await ctx.db
        .query("googleDriveImports")
        .withIndex("by_file", (q) =>
          q.eq("organizationId", organizationId).eq("fileId", file.fileId),
        )
        .order("desc")
        .take(10)
    ).find((one) => one.contentHash === file.contentHash);
    if (before && before.status !== "failed") return "already";
    const base = {
      organizationId,
      connectionId: connection._id,
      fileId: file.fileId,
      name: file.name,
      contentHash: file.contentHash,
      size: file.size,
      modifiedAt: file.modifiedAt,
    };
    if (file.contentHash) {
      const same = (
        await ctx.db
          .query("googleDriveImports")
          .withIndex("by_hash", (q) =>
            q.eq("organizationId", organizationId).eq("contentHash", file.contentHash),
          )
          .take(10)
      ).find((one) => one.status === "done" || one.status === "importing");
      if (same) {
        const fields = {
          ...base,
          status: "duplicate" as const,
          ...(same.uploadId ? { uploadId: same.uploadId } : {}),
          error: undefined,
        };
        if (before) await ctx.db.patch(before._id, fields);
        else await ctx.db.insert("googleDriveImports", fields);
        return "duplicate";
      }
    }
    const key = await freeUploadKey(ctx, organizationId, "Uploads/Google Drive/", file.name);
    const importId =
      before?._id ?? (await ctx.db.insert("googleDriveImports", { ...base, status: "importing" }));
    const queued = await enqueueJob(ctx, {
      organizationId,
      stepId: "storage-upload-s3",
      input: {
        file_url: downloadUrl(file.fileId),
        // The toolkit names files by their key in the bucket: the team's own folder.
        filename: `${teamFolder(organizationId)}${key}`,
      },
      createdBy: connection.userId,
    });
    if (!queued.ok) {
      await ctx.db.patch(importId, {
        status: "failed",
        error:
          queued.code === "no_toolkit"
            ? "Connect your toolkit first, so there is somewhere for files to go."
            : queued.message,
      });
      return "no_toolkit";
    }
    const uploadId = await ctx.db.insert("uploads", {
      organizationId,
      key,
      fileName: file.name,
      contentType: file.contentType,
      size: file.size,
      status: "uploading",
      createdBy: connection.userId,
      source: "google_drive",
    });
    await ctx.db.patch(queued.jobId, { googleDriveImportId: importId });
    await ctx.db.patch(importId, {
      status: "importing",
      uploadId,
      jobId: queued.jobId,
      error: undefined,
    });
    // Sent on separately, so bringing in several files never clashes with jobs other
    // work on the team is starting or finishing at the same moment.
    await ctx.scheduler.runAfter(0, internal.jobs.pumpTeam, { organizationId });
    return "started";
  },
});

export const importForJob = internalQuery({
  args: { googleDriveImportId: v.id("googleDriveImports") },
  handler: async (ctx, args) => await ctx.db.get(args.googleDriveImportId),
});

/**
 * The sign-in header the toolkit sends to Drive when it fetches a file. Made when the job
 * is sent, so it is never kept with the job.
 */
export async function googleDriveDownloadHeaders(
  ctx: ActionCtx,
  googleDriveImportId: Id<"googleDriveImports">,
): Promise<{ Authorization: string }> {
  const found: Doc<"googleDriveImports"> | null = await ctx.runQuery(
    internal.googleDrive.importForJob,
    { googleDriveImportId },
  );
  if (!found) throw new DriveSignInError("This file is no longer being brought in.");
  return {
    Authorization: `Bearer ${await accessTokenFor(ctx, found.connectionId, DOWNLOAD_FRESH_MS)}`,
  };
}

/**
 * The toolkit finished (or gave up on) a file's job. A finished one becomes a ready
 * upload: it joins the library, its details are read, and upload automations start.
 */
export async function onGoogleDriveJobFinished(
  ctx: MutationCtx,
  job: Doc<"jobs">,
  ok: boolean,
  error: string | null,
): Promise<void> {
  if (!job.googleDriveImportId) return;
  const found = await ctx.db.get(job.googleDriveImportId);
  if (!found || found.jobId !== job._id) return;
  const upload = found.uploadId ? await ctx.db.get(found.uploadId) : null;
  if (!ok || !upload) {
    await ctx.db.patch(found._id, {
      status: "failed",
      error: error ?? "The file could not be brought in.",
    });
    if (upload && upload.status === "uploading") await ctx.db.delete(upload._id);
    return;
  }
  await ctx.db.patch(found._id, { status: "done" });
  if (upload.status === "ready") return;
  await ctx.db.patch(upload._id, { status: "ready" });
  await addUploadToLibrary(ctx, { ...upload, status: "ready" });
  await ctx.scheduler.runAfter(0, internal.storage.readDetails, { uploadId: upload._id });
}

/** What the team already brought in, so a scan can count what is new. */
export const brought = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const imports = await ctx.db
      .query("googleDriveImports")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(2000);
    const live = imports.filter((one) => one.status !== "failed");
    return {
      files: live.map((one) => `${one.fileId}:${one.contentHash}`),
      hashes: live.map((one) => one.contentHash).filter(Boolean),
    };
  },
});
