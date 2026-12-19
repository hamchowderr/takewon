import { sameSecret } from "../lib/hmac";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { action, internalAction, internalMutation, internalQuery } from "../_generated/server";
import { type DropboxEntry, signatureOf } from "../lib/dropbox";
import {
  type DropboxFolderChoice,
  type ListPage,
  MAX_FOLDERS,
  type Mine,
  foldersOf,
  problemOf,
  rpc,
  signedIn,
} from "../lib/dropboxApi";

/** The folders inside one Dropbox folder ("" is the top), for picking ones to watch. */
export const browse = action({
  args: { organizationId: v.string(), path: v.string() },
  handler: async (ctx, args): Promise<DropboxFolderChoice[]> => {
    const found: Mine = await ctx.runQuery(internal.integrations.dropboxLink.mine, {
      organizationId: args.organizationId,
    });
    const token = await signedIn(ctx, found.row);
    const folders: DropboxFolderChoice[] = [];
    let response = await rpc(token, found.row, "files/list_folder", {
      path: args.path,
      recursive: false,
      include_deleted: false,
      limit: 2000,
    });
    for (let page = 0; page < 3; page++) {
      if (!response.ok) {
        const problem = await problemOf(response);
        throw new ConvexError({
          code: "dropbox_refused",
          message: problem.startsWith("path/not_found")
            ? "That folder is no longer in Dropbox."
            : `Dropbox did not list that folder (HTTP ${response.status}).`,
        });
      }
      const body = (await response.json()) as ListPage & {
        entries?: (DropboxEntry & { sharing_info?: unknown; shared_folder_id?: string })[];
      };
      for (const entry of body.entries ?? []) {
        if (entry[".tag"] !== "folder" || !entry.name) continue;
        folders.push({
          name: entry.name,
          path: entry.path_display ?? entry.path_lower ?? `/${entry.name}`,
          shared: Boolean(entry.sharing_info || entry.shared_folder_id),
        });
      }
      if (!body.has_more || !body.cursor) break;
      response = await rpc(token, found.row, "files/list_folder/continue", {
        cursor: body.cursor,
      });
    }
    return folders.sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const saveFolder = internalMutation({
  args: {
    connectionId: v.id("dropboxConnections"),
    path: v.string(),
    cursor: v.string(),
    recursive: v.optional(v.boolean()),
  },
  returns: v.union(v.id("dropboxFolders"), v.null()),
  handler: async (ctx, args) => {
    const connection = await ctx.db.get(args.connectionId);
    if (!connection) return null;
    const folders = await foldersOf(ctx, connection._id);
    const pathLower = args.path.toLowerCase();
    const before = folders.find((one) => one.pathLower === pathLower);
    if (before) return before._id;
    if (folders.length >= MAX_FOLDERS) {
      throw new ConvexError({
        code: "too_many",
        message: `You can watch up to ${MAX_FOLDERS} folders. Stop watching one first.`,
      });
    }
    return await ctx.db.insert("dropboxFolders", {
      organizationId: connection.organizationId,
      connectionId: connection._id,
      path: args.path,
      pathLower,
      cursor: args.cursor,
      ...(args.recursive === false ? { recursive: false } : {}),
      addedAt: Date.now(),
    });
  },
});

/**
 * Starts watching a folder and the folders inside it. Only files added from now on come
 * in by themselves; what is already there can be brought over from the list in Settings.
 */
export const addFolder = action({
  args: { organizationId: v.string(), path: v.string() },
  handler: async (ctx, args): Promise<Id<"dropboxFolders"> | null> => {
    const found: Mine = await ctx.runQuery(internal.integrations.dropboxLink.mine, {
      organizationId: args.organizationId,
    });
    const token = await signedIn(ctx, found.row);
    let path = args.path.replace(/\/+$/, "");
    if (path) {
      const meta = await rpc(token, found.row, "files/get_metadata", { path });
      const entry = (meta.ok ? await meta.json() : {}) as DropboxEntry;
      if (entry[".tag"] !== "folder") {
        throw new ConvexError({ code: "not_found", message: "That folder is not in Dropbox." });
      }
      path = entry.path_display ?? path;
    }
    const latest = await rpc(token, found.row, "files/list_folder/get_latest_cursor", {
      path,
      recursive: true,
      include_deleted: false,
    });
    const cursor = ((latest.ok ? await latest.json() : {}) as { cursor?: string }).cursor;
    if (!cursor) {
      throw new ConvexError({
        code: "dropbox_refused",
        message: `Dropbox did not let the dashboard watch that folder (HTTP ${latest.status}).`,
      });
    }
    return await ctx.runMutation(internal.integrations.dropboxFolders.saveFolder, {
      connectionId: found.row._id,
      path: path || "/",
      cursor,
    });
  },
});

// Watching.

export const watchedFolders = internalQuery({
  args: { connectionId: v.id("dropboxConnections") },
  handler: async (ctx, args) => await foldersOf(ctx, args.connectionId),
});

export const saveCursor = internalMutation({
  args: { folderId: v.id("dropboxFolders"), cursor: v.string() },
  handler: async (ctx, args) => {
    if (await ctx.db.get(args.folderId)) await ctx.db.patch(args.folderId, { cursor: args.cursor });
  },
});

export const watched = internalQuery({
  args: {},
  handler: async (ctx) => await ctx.db.query("dropboxConnections").take(500),
});

export const byAccount = internalQuery({
  args: { accountId: v.string() },
  handler: async (ctx, args) =>
    await ctx.db
      .query("dropboxConnections")
      .withIndex("by_account", (q) => q.eq("accountId", args.accountId))
      .take(5),
});

/**
 * Notices from Dropbox. Each is signed with the app's secret; one that is not is
 * refused. A notice only names the accounts whose files changed, so their watched
 * folders are looked in.
 */
export const takeEvent = internalAction({
  args: { body: v.string(), signature: v.string() },
  handler: async (ctx, args): Promise<{ status: number }> => {
    const secret = process.env.DROPBOX_APP_SECRET;
    if (!secret) return { status: 403 };
    if (!sameSecret(await signatureOf(secret, args.body), args.signature.toLowerCase())) {
      return { status: 403 };
    }
    let event: { list_folder?: { accounts?: string[] } };
    try {
      event = JSON.parse(args.body);
    } catch {
      return { status: 400 };
    }
    for (const accountId of new Set(event.list_folder?.accounts ?? [])) {
      for (const row of await ctx.runQuery(internal.integrations.dropboxFolders.byAccount, {
        accountId,
      })) {
        await ctx.scheduler.runAfter(0, internal.integrations.dropbox.check, {
          connectionId: row._id,
        });
      }
    }
    // Answered quickly whatever happened: Dropbox expects an answer within 10 seconds.
    return { status: 200 };
  },
});
