import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { action, internalAction, mutation, type MutationCtx, query } from "../_generated/server";
import { requireMember } from "../lib/authz";
import { sendSwitch, setSendSwitch } from "../lib/driveSend";
import { bucketOf, presign } from "../lib/bucket";
import {
  importShown,
  latestOnTeam,
  requireConnection,
  sendShown,
  teamConnections,
} from "../lib/connections";
import { accessTokenOf, newestAccountOf } from "../lib/accountTokens";
import { DROPBOX } from "../lib/linkProviders/shared";
import { askedPath, bringInFolder, folderPath, watchFolder } from "../lib/dropboxPulling";
import {
  type DropboxSendFields,
  finishUpload,
  sendErrorText,
  uploadPieces,
  uploadWhole,
} from "../lib/dropboxSending";
import { PIECE_BYTES, type PickedFile, pickFile, sendFolderOf } from "../lib/dropbox";
import { sizeOf } from "../lib/bucketPieces";
import {
  type DropboxMediaFolder,
  type ListPage,
  type LoadedSend,
  MAX_PULL_FOLDERS,
  MAX_SCANNED,
  MAX_SCAN_FOLDERS,
  type Mine,
  accessTokenFor,
  apiBase,
  changesIn,
  findMine,
  folderOfFile,
  foldersOf,
  latestCursor,
  ready,
  rpc,
  signedIn,
} from "../lib/dropboxApi";

/** What Settings shows: the viewer's own Dropbox, its folders, the team's, what came in. */
export const forTeam = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const team = await teamConnections(ctx, "dropboxConnections", args.organizationId, (one) => ({
      name: one.name,
    }));
    if (!team) return null;
    const { mine, others } = team;
    const imports = await latestOnTeam(ctx, "dropboxImports", args.organizationId, 20);
    const sends = await latestOnTeam(ctx, "dropboxSends", args.organizationId, 10);
    return {
      ready: ready(),
      me: mine
        ? {
            name: mine.name,
            email: mine.email,
            connectedAt: mine.connectedAt,
            autoImport: mine.autoImport,
            needsReconnect: mine.needsReconnect ?? false,
            teamSpace: Boolean(mine.rootNamespaceId),
            folders: (await foldersOf(ctx, mine._id)).map((one) => ({
              _id: one._id,
              path: one.path,
              recursive: one.recursive !== false,
            })),
          }
        : null,
      others,
      imports: imports.map(importShown),
      sends: sends.map((one) => ({ ...sendShown(one), dropboxPath: one.dropboxPath ?? null })),
    };
  },
});

/**
 * Puts the Dropbox the caller just linked to their account (Settings, through Better
 * Auth) on this team. Returns how it went, for Settings to say.
 */
export const attach = action({
  args: { organizationId: v.string() },
  returns: v.string(),
  handler: async (ctx, args): Promise<string> => {
    const userId = await ctx.runQuery(internal.integrations.dropboxLink.linker, args);
    if (!ready()) return "not_ready";
    const linked = await newestAccountOf(ctx, userId, DROPBOX);
    if (!linked) return "refused";
    let me: {
      account_id?: string;
      email?: string;
      name?: { display_name?: string };
      root_info?: { root_namespace_id?: string; home_namespace_id?: string };
    };
    try {
      const token = await accessTokenOf(ctx, linked._id);
      const response = await fetch(`${apiBase()}/2/users/get_current_account`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      });
      if (!response.ok) return "refused";
      me = (await response.json()) as typeof me;
    } catch {
      return "unreachable";
    }
    if (!me.account_id) return "refused";
    const root = me.root_info?.root_namespace_id;
    const teamSpace = root && root !== me.root_info?.home_namespace_id ? root : undefined;
    const saved = await ctx.runMutation(internal.integrations.dropboxLink.saveConnection, {
      organizationId: args.organizationId,
      userId,
      authAccountId: linked._id,
      accountId: me.account_id,
      email: me.email ?? "",
      name: me.name?.display_name || me.email || "Dropbox",
      ...(teamSpace ? { rootNamespaceId: teamSpace } : {}),
    });
    // A refused Dropbox, or the one this replaced, is let go once no team uses it.
    const letGo = saved.result === "connected" ? saved.replaced : linked._id;
    if (letGo) {
      await ctx.runAction(internal.integrations.dropboxLink.release, { authAccountId: letGo });
    }
    return saved.result;
  },
});

/** Whether new files in the caller's watched folders come in by themselves. */
export const setAutoImport = mutation({
  args: { organizationId: v.string(), autoImport: v.boolean() },
  handler: async (ctx, args) => {
    const mine = await requireConnection(ctx, "dropboxConnections", args.organizationId);
    await ctx.db.patch(mine._id, { autoImport: args.autoImport });
    // Switched back on: what was added while it was off waits to be brought in by hand.
    if (args.autoImport && !mine.autoImport) {
      await ctx.scheduler.runAfter(0, internal.integrations.dropbox.skipAhead, {
        connectionId: mine._id,
      });
    }
  },
});

/** Stops watching one folder. What came in from it stays. */
export const removeFolder = mutation({
  args: { folderId: v.id("dropboxFolders") },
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

/**
 * Forgets the caller's Dropbox on this team: its watched folders, and automations that
 * sent files to it stop doing so. Files brought in stay.
 */
export const disconnect = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const mine = await findMine(ctx, args.organizationId, userId);
    if (!mine) return;
    await forgetDropbox(ctx, mine);
  },
});

/** Removes a Dropbox connection, its watched folders and automations' sends to it. */
export async function forgetDropbox(ctx: MutationCtx, row: Doc<"dropboxConnections">) {
  for (const folder of await foldersOf(ctx, row._id)) await ctx.db.delete(folder._id);
  const automations = await ctx.db
    .query("automations")
    .withIndex("by_organization", (q) => q.eq("organizationId", row.organizationId))
    .take(500);
  for (const automation of automations) {
    if (automation.dropboxSend?.connectionId === row._id) {
      await ctx.db.patch(automation._id, { dropboxSend: undefined });
    }
  }
  await ctx.db.delete(row._id);
  if (row.authAccountId) {
    await ctx.scheduler.runAfter(0, internal.integrations.dropboxLink.release, {
      authAccountId: row.authAccountId,
    });
  }
}

/**
 * Reads the caller's whole Dropbox (team folders too, on a team account) and lists every
 * folder that has videos, sounds or pictures right in it, with how many and how many
 * are new to Uploads. Folders already watched are marked.
 */
export const scan = action({
  args: { organizationId: v.string() },
  handler: async (ctx, args): Promise<{ folders: DropboxMediaFolder[]; partial: boolean }> => {
    const found: Mine = await ctx.runQuery(internal.integrations.dropboxLink.mine, {
      organizationId: args.organizationId,
    });
    const done = await ctx.runQuery(internal.integrations.dropboxImport.brought, {
      organizationId: args.organizationId,
    });
    const files = new Set(done.files);
    const hashes = new Set(done.hashes);
    const token = await signedIn(ctx, found.row);
    const counts = new Map<string, DropboxMediaFolder>();
    let read = 0;
    let partial = false;
    let response = await rpc(token, found.row, "files/list_folder", {
      path: "",
      recursive: true,
      include_deleted: false,
      limit: 2000,
    });
    for (;;) {
      if (!response.ok) {
        throw new ConvexError({
          code: "dropbox_refused",
          message: `Dropbox did not list your files (HTTP ${response.status}).`,
        });
      }
      const body = (await response.json()) as ListPage;
      for (const entry of body.entries ?? []) {
        const picked = pickFile(entry);
        if (!picked) continue;
        const path = folderOfFile(picked.path);
        const key = path.toLowerCase();
        const row = counts.get(key) ?? {
          path,
          name: path === "/" ? "Dropbox" : path.slice(path.lastIndexOf("/") + 1),
          files: 0,
          fresh: 0,
          watched: false,
        };
        row.files++;
        const isIn =
          files.has(`${picked.fileId}:${picked.contentHash}`) ||
          (picked.contentHash !== "" && hashes.has(picked.contentHash));
        if (!isIn) row.fresh++;
        counts.set(key, row);
      }
      read += body.entries?.length ?? 0;
      if (!body.has_more || !body.cursor) break;
      if (read >= MAX_SCANNED) {
        partial = true;
        break;
      }
      response = await rpc(token, found.row, "files/list_folder/continue", { cursor: body.cursor });
    }
    const watched = new Set(found.folders.map((one) => one.pathLower));
    for (const [key, row] of counts) row.watched = watched.has(key);
    const folders = [...counts.values()]
      .sort((a, b) => b.files - a.files || a.path.localeCompare(b.path))
      .slice(0, MAX_SCAN_FOLDERS);
    return { folders, partial };
  },
});

/**
 * The one button: watches each ticked folder (only the files right in it, as the scan
 * counted them) and brings in what is already there and not in Uploads yet.
 */
export const pullIn = action({
  args: { organizationId: v.string(), paths: v.array(v.string()) },
  handler: async (ctx, args): Promise<{ watching: number; started: number; more: boolean }> => {
    if (args.paths.length > MAX_PULL_FOLDERS) {
      throw new ConvexError({
        code: "too_many",
        message: `Pick up to ${MAX_PULL_FOLDERS} folders at a time.`,
      });
    }
    const found: Mine = await ctx.runQuery(internal.integrations.dropboxLink.mine, {
      organizationId: args.organizationId,
    });
    const token = await signedIn(ctx, found.row);
    let watching = 0;
    let started = 0;
    let more = false;
    for (const asked of args.paths) {
      const given = askedPath(asked);
      if (given === null) continue;
      const path = await folderPath(token, found, given, asked);
      await watchFolder(ctx, token, found, path, asked);
      watching++;
      const brought = await bringInFolder(ctx, token, found, path, started);
      started = brought.started;
      more ||= brought.more;
    }
    return { watching, started, more };
  },
});

/** Looks in each of a member's watched folders and brings in what is new. */
export const check = internalAction({
  args: { connectionId: v.id("dropboxConnections") },
  handler: async (ctx, args) => {
    if (!ready()) return;
    const row = await ctx.runQuery(internal.integrations.dropboxLink.connection, args);
    if (!row || row.needsReconnect || !row.autoImport) return;
    let token: string;
    try {
      token = await accessTokenFor(ctx, row._id);
    } catch {
      return;
    }
    const folders = await ctx.runQuery(internal.integrations.dropboxFolders.watchedFolders, args);
    const seen = new Set<string>();
    for (const folder of folders) {
      let changes: { files: PickedFile[]; cursor: string | null };
      try {
        changes = await changesIn(token, row, folder);
      } catch {
        continue;
      }
      for (const file of changes.files) {
        if (seen.has(file.fileId)) continue;
        seen.add(file.fileId);
        await ctx.runMutation(internal.integrations.dropboxImport.startImport, {
          connectionId: row._id,
          file,
        });
      }
      if (changes.cursor && changes.cursor !== folder.cursor) {
        await ctx.runMutation(internal.integrations.dropboxFolders.saveCursor, {
          folderId: folder._id,
          cursor: changes.cursor,
        });
      }
    }
    await ctx.runMutation(internal.integrations.dropboxLink.patchConnection, {
      connectionId: row._id,
      fields: { lastCheckedAt: Date.now() },
    });
  },
});

/** Moves every watched folder's place up to now, so older changes are not brought in. */
export const skipAhead = internalAction({
  args: { connectionId: v.id("dropboxConnections") },
  handler: async (ctx, args) => {
    if (!ready()) return;
    const row = await ctx.runQuery(internal.integrations.dropboxLink.connection, args);
    if (!row) return;
    let token: string;
    try {
      token = await accessTokenFor(ctx, row._id);
    } catch {
      return;
    }
    for (const folder of await ctx.runQuery(
      internal.integrations.dropboxFolders.watchedFolders,
      args,
    )) {
      const cursor = await latestCursor(token, row, folder).catch(() => null);
      if (cursor)
        await ctx.runMutation(internal.integrations.dropboxFolders.saveCursor, {
          folderId: folder._id,
          cursor,
        });
    }
  },
});

/** Every 15 minutes: looks in each watched folder in case a notice from Dropbox was lost. */
export const sweep = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!ready()) return;
    const rows = await ctx.runQuery(internal.integrations.dropboxFolders.watched, {});
    for (const row of rows) {
      if (row.needsReconnect || !row.autoImport) continue;
      await ctx.scheduler.runAfter(0, internal.integrations.dropbox.check, {
        connectionId: row._id,
      });
    }
  },
});

// Sending finished files to Dropbox.

/** What an automation's "Send to Dropbox" switch shows. */
export const forAutomation = query({
  args: { automationId: v.id("automations") },
  handler: async (ctx, args) =>
    ready()
      ? await sendSwitch(ctx, "dropbox", args.automationId, (picked, automation) =>
          sendFolderOf(picked, automation.name),
        )
      : null,
});

/**
 * Switches an automation's finished files going to Dropbox on or off. On, they go to the
 * caller's own Dropbox, into the folder they picked or "/Takewon/<automation>".
 */
export const setSend = mutation({
  args: {
    automationId: v.id("automations"),
    on: v.boolean(),
    folder: v.optional(v.string()),
  },
  handler: async (ctx, args) => await setSendSwitch(ctx, "dropbox", args),
});

/** Sends a failed file to Dropbox again, from the start. */
export const sendAgain = mutation({
  args: { sendId: v.id("dropboxSends") },
  handler: async (ctx, args) => {
    const send = await ctx.db.get(args.sendId);
    if (!send) return;
    await requireMember(ctx, send.organizationId);
    if (send.status !== "failed") return;
    await ctx.db.patch(send._id, {
      status: "sending",
      offset: 0,
      sessionId: undefined,
      error: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.integrations.dropbox.sendOne, { sendId: send._id });
  },
});

export const sendOne = internalAction({
  args: { sendId: v.id("dropboxSends") },
  handler: async (ctx, args): Promise<void> => {
    const loaded: LoadedSend = await ctx.runQuery(internal.integrations.dropboxSend.loadSend, args);
    if (!loaded) return;
    const { send, row, storage } = loaded;
    const patch = (fields: DropboxSendFields) =>
      ctx.runMutation(internal.integrations.dropboxSend.patchSend, { sendId: send._id, fields });
    const fail = async (error: string): Promise<void> => {
      await patch({ status: "failed", error });
    };
    if (!row) return await fail("That Dropbox is no longer connected.");
    if (!storage) return await fail("The team's toolkit storage is not connected.");
    try {
      const token = await accessTokenFor(ctx, row._id);
      const link = await presign(await bucketOf(storage), "GET", send.key, 3600);
      const size = send.size > 0 ? send.size : await sizeOf(link);
      if (size !== send.size) await patch({ size });
      const commit = {
        path: `${send.folder}/${send.name}`,
        mode: "add",
        autorename: true,
        mute: true,
      };
      const upload = { token, row, home: send.home === true, send, link, size, commit };
      if (size <= PIECE_BYTES) return await uploadWhole(upload, patch);
      const { offset, sessionId } = await uploadPieces(upload, patch);
      if (offset < size) {
        await ctx.scheduler.runAfter(0, internal.integrations.dropbox.sendOne, args);
        return;
      }
      await finishUpload(upload, offset, sessionId, patch);
    } catch (error) {
      await fail(sendErrorText(error));
    }
  },
});
