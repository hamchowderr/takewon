import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from "../_generated/server";
import { requireMember } from "../lib/teamAuthz";
import {
  beginLink,
  latestOnTeam,
  requireConnection,
  takeLinkStart,
  teamConnections,
} from "../lib/connections";
import {
  finishGoogleLink,
  googleAccountRefusal,
  googleConnectionArgs,
  googleTokenArgs,
  markGoogleSignInLost,
  saveGoogleTokens,
} from "../lib/googleLink";
import { googleAuthorizeUrl, googleReady, revokeGoogleToken } from "../lib/googleOAuth";
import {
  DRIVE_ITEM_FIELDS,
  DRIVE_STATE_PREFIX,
  type DriveItem,
  FOLDER_MIME,
  GOOGLE_DRIVE_SCOPES,
  grantedDrive,
  isDriveId,
  pickDriveFile,
} from "../lib/googleDrive";

import { redirectUri } from "../lib/googleMeetApp/app";
import {
  MAX_FOLDERS,
  MAX_PULL_FOLDERS,
  MAX_BRING,
  MEDIA_QUERY,
  driveGet,
  listAll,
  type Mine,
  foldersOf,
  signedIn,
  refusedMessage,
  type DriveMediaFolder,
  readDrive,
  startToken,
} from "../lib/googleDriveApp/drive";
import {
  fileArgs,
  type StartOutcome,
  startImportArgs,
  startDriveImport,
} from "../lib/googleDriveApp/import";
import { checkArgs, checkDriveChanges } from "../lib/googleDriveApp/watch";

/**
 * Google Drive, both ways. It uses the dashboard's one Google app, the same as Google Meet
 * (GOOGLE_MEET_CLIENT_ID and GOOGLE_MEET_CLIENT_SECRET) and its return address, so hosted
 * teams connect with one click and nobody enters keys. Each member connects their own
 * Drive from Settings. A Drive sign-in's state starts with "drive.", which is how the
 * shared return address tells it from a Meet one.
 */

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
    const team = await teamConnections(
      ctx,
      "googleDriveConnections",
      args.organizationId,
      (one) => ({
        googleName: one.googleName,
      }),
    );
    if (!team) return null;
    const { mine, others } = team;
    const imports = await latestOnTeam(ctx, "googleDriveImports", args.organizationId, 20);
    return {
      ready: googleReady(),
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
    const nonce = await beginLink(ctx, "googleDriveLinkStarts", args.organizationId, {
      name: "Google Drive",
      ready: googleReady(),
    });
    return googleAuthorizeUrl(GOOGLE_DRIVE_SCOPES, `${DRIVE_STATE_PREFIX}${nonce}`, redirectUri());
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
    await ctx.scheduler.runAfter(0, internal.integrations.googleDrive.revoke, {
      tokenCipher: mine.refreshTokenCipher,
    });
  },
});

export const revoke = internalAction({
  args: { tokenCipher: v.string() },
  handler: async (_ctx, args) => await revokeGoogleToken(args.tokenCipher),
});

// Signing in.

/** Uses up a started sign-in. Null when it is unknown or too old. */
export const takeStart = internalMutation({
  args: { nonce: v.string() },
  handler: async (ctx, args) => await takeLinkStart(ctx, "googleDriveLinkStarts", args.nonce),
});

/** Saves a Google Drive a member connected. Returns how it went, for Settings. */
export const saveConnection = internalMutation({
  args: googleConnectionArgs,
  returns: v.string(),
  handler: async (ctx, args) => {
    const refusal = await googleAccountRefusal(ctx, "googleDriveConnections", args);
    if (refusal) return refusal;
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
    const connectionId = mine ? mine._id : await ctx.db.insert("googleDriveConnections", fields);
    await ctx.scheduler.runAfter(0, internal.integrations.googleDrive.scanLater, { connectionId });
    return "connected";
  },
});

/**
 * Finishes a Google Drive sign-in: trades the code for tokens, finds the account, saves
 * it. `nonce` is the state without its "drive." start.
 */
export const finishLink = internalAction({
  args: { code: v.string(), nonce: v.string() },
  returns: v.string(),
  handler: async (ctx, args): Promise<string> =>
    await finishGoogleLink(ctx, {
      code: args.code,
      redirectUri: redirectUri(),
      granted: grantedDrive,
      fallbackName: "Google Drive",
      take: () =>
        ctx.runMutation(internal.integrations.googleDrive.takeStart, { nonce: args.nonce }),
      save: (account) => ctx.runMutation(internal.integrations.googleDrive.saveConnection, account),
      settingsUrl,
    }),
});

// Tokens.

export const connection = internalQuery({
  args: { connectionId: v.id("googleDriveConnections") },
  handler: async (ctx, args) => await ctx.db.get(args.connectionId),
});

export const saveTokens = internalMutation({
  args: { connectionId: v.id("googleDriveConnections"), ...googleTokenArgs },
  handler: async (ctx, { connectionId, ...tokens }) =>
    await saveGoogleTokens(ctx, connectionId, tokens),
});

/** Google no longer accepts the account's sign-in: stop asking, and say so in Settings. */
export const markSignInLost = internalMutation({
  args: { connectionId: v.id("googleDriveConnections") },
  handler: async (ctx, args) => await markGoogleSignInLost(ctx, args.connectionId),
});

// Reading Drive.

export const mine = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const row = await requireConnection(ctx, "googleDriveConnections", args.organizationId);
    return { row, folders: await foldersOf(ctx, row._id) };
  },
});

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
    const found: Mine = await ctx.runQuery(internal.integrations.googleDrive.mine, {
      organizationId: args.organizationId,
    });
    const result = await readDrive(ctx, found.row);
    await ctx.runMutation(internal.integrations.googleDrive.saveScan, {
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
    const row = await ctx.runQuery(internal.integrations.googleDrive.connection, args);
    if (!row) return;
    try {
      const result = await readDrive(ctx, row);
      await ctx.runMutation(internal.integrations.googleDrive.saveScan, {
        connectionId: row._id,
        ...result,
      });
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
    const found: Mine = await ctx.runQuery(internal.integrations.googleDrive.mine, {
      organizationId: args.organizationId,
    });
    const token = await signedIn(ctx, found.row);
    // From here on, new files are found through Drive's changes; what is there now is
    // brought in below.
    if (!found.row.changesToken) {
      await ctx.runMutation(internal.integrations.googleDrive.saveChangesToken, {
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
      await ctx.runMutation(internal.integrations.googleDrive.saveFolder, {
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
        const outcome = await ctx.runMutation(internal.integrations.googleDrive.startImport, {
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
    const row = await requireConnection(ctx, "googleDriveConnections", args.organizationId);
    // Switched back on: from now, not everything added while it was off. The next check
    // starts Drive's changes afresh.
    await ctx.db.patch(row._id, {
      autoImport: args.autoImport,
      ...(args.autoImport && !row.autoImport ? { changesToken: undefined } : {}),
    });
  },
});

// Watching.

export const watchedFolders = internalQuery({
  args: { connectionId: v.id("googleDriveConnections") },
  handler: async (ctx, args) => await foldersOf(ctx, args.connectionId),
});

/**
 * Reads Drive's changes since the last check and brings in each new or changed video,
 * sound or picture sitting right in a watched folder.
 */
export const check = internalAction({
  args: checkArgs,
  handler: (ctx, args) => checkDriveChanges(ctx, args),
});

export const watching = internalQuery({
  args: {},
  handler: async (ctx) => await ctx.db.query("googleDriveConnections").take(500),
});

/** Every few minutes: each connected Drive with watched folders is checked for new files. */
export const sweep = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!googleReady()) return;
    for (const row of await ctx.runQuery(internal.integrations.googleDrive.watching, {})) {
      if (row.signInLostAt !== undefined || !row.autoImport) continue;
      await ctx.scheduler.runAfter(0, internal.integrations.googleDrive.check, {
        connectionId: row._id,
      });
    }
  },
});

// Bringing a file in.

/**
 * Starts bringing one file in: records an upload on its way, and has the toolkit stream
 * the file from Drive into the team's folder. A file already in (the same file, or the very
 * same contents from another folder or teammate) is left alone; one that failed is tried
 * again; a changed file comes in as a new upload.
 */
export const startImport = internalMutation({
  args: startImportArgs,
  handler: (ctx, args): Promise<StartOutcome> => startDriveImport(ctx, args),
});

export const importForJob = internalQuery({
  args: { googleDriveImportId: v.id("googleDriveImports") },
  handler: async (ctx, args) => await ctx.db.get(args.googleDriveImportId),
});

/** What the team already brought in, so a scan can count what is new. */
export const brought = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const imports = await latestOnTeam(ctx, "googleDriveImports", args.organizationId, 2000);
    const live = imports.filter((one) => one.status !== "failed");
    return {
      files: live.map((one) => `${one.fileId}:${one.contentHash}`),
      hashes: live.map((one) => one.contentHash).filter(Boolean),
    };
  },
});
