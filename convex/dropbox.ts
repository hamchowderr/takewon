import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import { action, internalAction, mutation, query } from "./_generated/server";
import { isMember, requireMember } from "./lib/authz";
import { bucketOf, presign } from "./lib/bucket";
import { decryptSecret } from "./lib/crypto";
import {
  type DropboxEntry,
  nextPiece,
  PIECE_BYTES,
  PIECES_PER_TURN,
  type PickedFile,
  pickFile,
  sendFolderOf,
} from "./lib/dropbox";
import { readPiece, SendError, sizeOf } from "./lib/bucketPieces";
import {
  DROPBOX_SCOPES,
  type DropboxMediaFolder,
  DropboxSignInError,
  type ListPage,
  type LoadedSend,
  MAX_BRING,
  MAX_PULL_FOLDERS,
  MAX_SCANNED,
  MAX_SCAN_FOLDERS,
  type Mine,
  accessTokenFor,
  apiBase,
  authBase,
  changesIn,
  content,
  findMine,
  folderOfFile,
  foldersOf,
  latestCursor,
  randomText,
  ready,
  redirectUri,
  refused,
  rpc,
  signedIn,
  tokens,
} from "./lib/dropboxApi";

/** What Settings shows: the viewer's own Dropbox, its folders, the team's, what came in. */
export const forTeam = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    if (!(await isMember(ctx, args.organizationId))) return null;
    const { userId } = await requireMember(ctx, args.organizationId);
    const connections = await ctx.db
      .query("dropboxConnections")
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
      .query("dropboxImports")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(20);
    const sends = await ctx.db
      .query("dropboxSends")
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
            teamSpace: Boolean(mine.rootNamespaceId),
            folders: (await foldersOf(ctx, mine._id)).map((one) => ({
              _id: one._id,
              path: one.path,
              recursive: one.recursive !== false,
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
        dropboxPath: one.dropboxPath ?? null,
        size: one.size,
        offset: one.offset,
        status: one.status,
        error: one.error ?? null,
      })),
    };
  },
});

/** Starts a Dropbox sign-in from Settings and returns the address to open. */
export const startLink = mutation({
  args: { organizationId: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    if (!ready()) {
      throw new ConvexError({
        code: "not_ready",
        message: "Dropbox is not set up on this dashboard yet.",
      });
    }
    const nonce = randomText();
    await ctx.db.insert("dropboxLinkStarts", {
      nonce,
      organizationId: args.organizationId,
      userId,
      createdAt: Date.now(),
    });
    const url = new URL(`${authBase()}/oauth2/authorize`);
    url.searchParams.set("client_id", process.env.DROPBOX_APP_KEY!);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", redirectUri());
    // Offline: a refresh token, so files keep coming in with nobody signed in.
    url.searchParams.set("token_access_type", "offline");
    url.searchParams.set("scope", DROPBOX_SCOPES.join(" "));
    url.searchParams.set("state", nonce);
    return url.toString();
  },
});

/** Whether new files in the caller's watched folders come in by themselves. */
export const setAutoImport = mutation({
  args: { organizationId: v.string(), autoImport: v.boolean() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const mine = await findMine(ctx, args.organizationId, userId);
    if (!mine) {
      throw new ConvexError({ code: "not_connected", message: "Connect your Dropbox first." });
    }
    await ctx.db.patch(mine._id, { autoImport: args.autoImport });
    // Switched back on: what was added while it was off waits to be brought in by hand.
    if (args.autoImport && !mine.autoImport) {
      await ctx.scheduler.runAfter(0, internal.dropbox.skipAhead, { connectionId: mine._id });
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
    for (const folder of await foldersOf(ctx, mine._id)) await ctx.db.delete(folder._id);
    const automations = await ctx.db
      .query("automations")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(500);
    for (const automation of automations) {
      if (automation.dropboxSend?.connectionId === mine._id) {
        await ctx.db.patch(automation._id, { dropboxSend: undefined });
      }
    }
    await ctx.db.delete(mine._id);
    await ctx.scheduler.runAfter(0, internal.dropbox.revoke, {
      refreshTokenCipher: mine.refreshTokenCipher,
    });
  },
});

/** Tells Dropbox the dashboard no longer needs the sign-in. */
export const revoke = internalAction({
  args: { refreshTokenCipher: v.string() },
  handler: async (_ctx, args) => {
    if (!ready()) return;
    try {
      const token = await tokens({
        grant_type: "refresh_token",
        refresh_token: await decryptSecret(args.refreshTokenCipher),
      });
      if (!token) return;
      await fetch(`${apiBase()}/2/auth/token/revoke`, {
        method: "POST",
        headers: { authorization: `Bearer ${token.access_token}` },
      });
    } catch {
      // A sign-in nobody uses does no harm; Dropbox lists it under connected apps.
    }
  },
});

/**
 * Reads the caller's whole Dropbox (team folders too, on a team account) and lists every
 * folder that has videos, sounds or pictures right in it, with how many and how many
 * are new to Uploads. Folders already watched are marked.
 */
export const scan = action({
  args: { organizationId: v.string() },
  handler: async (ctx, args): Promise<{ folders: DropboxMediaFolder[]; partial: boolean }> => {
    const found: Mine = await ctx.runQuery(internal.dropboxLink.mine, {
      organizationId: args.organizationId,
    });
    const done = await ctx.runQuery(internal.dropboxImport.brought, {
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
    const found: Mine = await ctx.runQuery(internal.dropboxLink.mine, {
      organizationId: args.organizationId,
    });
    const token = await signedIn(ctx, found.row);
    let watching = 0;
    let started = 0;
    let more = false;
    for (const asked of args.paths) {
      let path = asked === "/" ? "" : asked.replace(/\/+$/, "");
      if (path && !path.startsWith("/")) continue;
      // Each folder is looked up in Dropbox again rather than taken on trust.
      if (path) {
        const meta = await rpc(token, found.row, "files/get_metadata", { path });
        const entry = (meta.ok ? await meta.json() : {}) as DropboxEntry;
        if (entry[".tag"] !== "folder") {
          throw new ConvexError({
            code: "not_found",
            message: `${asked} is not in your Dropbox any more.`,
          });
        }
        path = entry.path_display ?? path;
      }
      const latest = await rpc(token, found.row, "files/list_folder/get_latest_cursor", {
        path,
        recursive: false,
        include_deleted: false,
      });
      const cursor = ((latest.ok ? await latest.json() : {}) as { cursor?: string }).cursor;
      if (!cursor) {
        throw new ConvexError({
          code: "not_found",
          message: `${asked} is not in your Dropbox any more.`,
        });
      }
      const already = found.folders.some((one) => one.pathLower === (path || "/").toLowerCase());
      if (!already) {
        await ctx.runMutation(internal.dropboxFolders.saveFolder, {
          connectionId: found.row._id,
          path: path || "/",
          cursor,
          recursive: false,
        });
      }
      watching++;
      let response = await rpc(token, found.row, "files/list_folder", {
        path,
        recursive: false,
        include_deleted: false,
        limit: 2000,
      });
      for (let page = 0; page < 10; page++) {
        if (!response.ok) break;
        const body = (await response.json()) as ListPage;
        for (const entry of body.entries ?? []) {
          const file = pickFile(entry);
          if (!file) continue;
          if (started >= MAX_BRING) {
            more = true;
            break;
          }
          const outcome = await ctx.runMutation(internal.dropboxImport.startImport, {
            connectionId: found.row._id,
            file,
          });
          if (outcome === "no_toolkit") {
            throw new ConvexError({
              code: "no_toolkit",
              message: "Connect your toolkit first, so there is somewhere for files to go.",
            });
          }
          if (outcome === "started") started++;
        }
        if (more || !body.has_more || !body.cursor) break;
        response = await rpc(token, found.row, "files/list_folder/continue", {
          cursor: body.cursor,
        });
      }
    }
    return { watching, started, more };
  },
});

/** Looks in each of a member's watched folders and brings in what is new. */
export const check = internalAction({
  args: { connectionId: v.id("dropboxConnections") },
  handler: async (ctx, args) => {
    if (!ready()) return;
    const row = await ctx.runQuery(internal.dropboxLink.connection, args);
    if (!row || row.needsReconnect || !row.autoImport) return;
    let token: string;
    try {
      token = await accessTokenFor(ctx, row._id);
    } catch {
      return;
    }
    const folders = await ctx.runQuery(internal.dropboxFolders.watchedFolders, args);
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
        await ctx.runMutation(internal.dropboxImport.startImport, { connectionId: row._id, file });
      }
      if (changes.cursor && changes.cursor !== folder.cursor) {
        await ctx.runMutation(internal.dropboxFolders.saveCursor, {
          folderId: folder._id,
          cursor: changes.cursor,
        });
      }
    }
    await ctx.runMutation(internal.dropboxLink.patchConnection, {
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
    const row = await ctx.runQuery(internal.dropboxLink.connection, args);
    if (!row) return;
    let token: string;
    try {
      token = await accessTokenFor(ctx, row._id);
    } catch {
      return;
    }
    for (const folder of await ctx.runQuery(internal.dropboxFolders.watchedFolders, args)) {
      const cursor = await latestCursor(token, row, folder).catch(() => null);
      if (cursor)
        await ctx.runMutation(internal.dropboxFolders.saveCursor, { folderId: folder._id, cursor });
    }
  },
});

/** Every 15 minutes: looks in each watched folder in case a notice from Dropbox was lost. */
export const sweep = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!ready()) return;
    const rows = await ctx.runQuery(internal.dropboxFolders.watched, {});
    for (const row of rows) {
      if (row.needsReconnect || !row.autoImport) continue;
      await ctx.scheduler.runAfter(0, internal.dropbox.check, { connectionId: row._id });
    }
  },
});

// Sending finished files to Dropbox.

/** What an automation's "Send to Dropbox" switch shows. */
export const forAutomation = query({
  args: { automationId: v.id("automations") },
  handler: async (ctx, args) => {
    const automation = await ctx.db.get(args.automationId);
    if (!automation) return null;
    if (!(await isMember(ctx, automation.organizationId))) return null;
    const { userId } = await requireMember(ctx, automation.organizationId);
    const mineRow = await findMine(ctx, automation.organizationId, userId);
    const send = automation.dropboxSend;
    const target = send ? await ctx.db.get(send.connectionId) : null;
    if (!ready() || (!mineRow && !target)) return null;
    return {
      on: Boolean(send && target),
      canSwitch: Boolean(mineRow) || Boolean(target && target.userId === userId),
      account: target?.name ?? mineRow?.name ?? "",
      mine: target ? target.userId === userId : true,
      folder: sendFolderOf(send?.folder, automation.name),
    };
  },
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
  handler: async (ctx, args) => {
    const automation = await ctx.db.get(args.automationId);
    if (!automation)
      throw new ConvexError({ code: "not_found", message: "That automation is gone." });
    const { userId } = await requireMember(ctx, automation.organizationId);
    if (!args.on) {
      await ctx.db.patch(automation._id, { dropboxSend: undefined });
      return;
    }
    const mineRow = await findMine(ctx, automation.organizationId, userId);
    if (!mineRow) {
      throw new ConvexError({
        code: "not_connected",
        message: "Connect your Dropbox in Settings first.",
      });
    }
    const folder = args.folder?.trim().replace(/\/+$/, "");
    if (folder !== undefined && folder !== "" && !folder.startsWith("/")) {
      throw new ConvexError({ code: "bad_folder", message: "A Dropbox folder starts with /." });
    }
    await ctx.db.patch(automation._id, {
      dropboxSend: { connectionId: mineRow._id, by: userId, ...(folder ? { folder } : {}) },
    });
  },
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
    await ctx.scheduler.runAfter(0, internal.dropbox.sendOne, { sendId: send._id });
  },
});

export const sendOne = internalAction({
  args: { sendId: v.id("dropboxSends") },
  handler: async (ctx, args): Promise<void> => {
    const loaded: LoadedSend = await ctx.runQuery(internal.dropboxSend.loadSend, args);
    if (!loaded) return;
    const { send, row, storage } = loaded;
    const fail = async (error: string): Promise<void> => {
      await ctx.runMutation(internal.dropboxSend.patchSend, {
        sendId: send._id,
        fields: { status: "failed", error },
      });
    };
    if (!row) return await fail("That Dropbox is no longer connected.");
    if (!storage) return await fail("The team's toolkit storage is not connected.");
    const home = send.home === true;
    try {
      const token = await accessTokenFor(ctx, row._id);
      const link = await presign(await bucketOf(storage), "GET", send.key, 3600);
      const size = send.size > 0 ? send.size : await sizeOf(link);
      if (size !== send.size) {
        await ctx.runMutation(internal.dropboxSend.patchSend, {
          sendId: send._id,
          fields: { size },
        });
      }
      const commit = {
        path: `${send.folder}/${send.name}`,
        mode: "add",
        autorename: true,
        mute: true,
      };
      if (size <= PIECE_BYTES) {
        const response = await content(
          token,
          row,
          home,
          "files/upload",
          commit,
          await readPiece(link, 0, size - 1),
        );
        if (!response.ok) throw await refused(response, send.name);
        const meta = (await response.json()) as DropboxEntry;
        await ctx.runMutation(internal.dropboxSend.patchSend, {
          sendId: send._id,
          fields: { status: "done", offset: size, dropboxPath: meta.path_display ?? commit.path },
        });
        return;
      }
      let offset = send.offset;
      let sessionId = send.sessionId;
      for (let turn = 0; turn < PIECES_PER_TURN; turn++) {
        const piece = nextPiece(offset, size);
        if (!piece) break;
        const bytes = await readPiece(link, piece.start, piece.end);
        const response = sessionId
          ? await content(
              token,
              row,
              home,
              "files/upload_session/append_v2",
              { cursor: { session_id: sessionId, offset }, close: false },
              bytes,
            )
          : await content(token, row, home, "files/upload_session/start", { close: false }, bytes);
        if (!response.ok) throw await refused(response, send.name);
        if (!sessionId) {
          sessionId = ((await response.json()) as { session_id?: string }).session_id;
          if (!sessionId) throw new SendError("Dropbox did not start taking the file.");
        } else {
          await response.body?.cancel();
        }
        offset += bytes.byteLength;
        await ctx.runMutation(internal.dropboxSend.patchSend, {
          sendId: send._id,
          fields: { offset, sessionId },
        });
      }
      if (offset < size) {
        await ctx.scheduler.runAfter(0, internal.dropbox.sendOne, args);
        return;
      }
      const finished = await content(
        token,
        row,
        home,
        "files/upload_session/finish",
        { cursor: { session_id: sessionId, offset }, commit },
        null,
      );
      if (!finished.ok) throw await refused(finished, send.name);
      const meta = (await finished.json()) as DropboxEntry;
      await ctx.runMutation(internal.dropboxSend.patchSend, {
        sendId: send._id,
        fields: { status: "done", dropboxPath: meta.path_display ?? commit.path },
      });
    } catch (error) {
      await fail(
        error instanceof SendError || error instanceof DropboxSignInError
          ? error.message
          : "Dropbox or the storage could not be reached.",
      );
    }
  },
});
