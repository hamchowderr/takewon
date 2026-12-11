import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { isMember, requireMember } from "./lib/teamAuthz";
import { bucketOf, presign, storageConnection } from "./lib/bucket";
import { decryptSecret, encryptSecret } from "./lib/crypto";
import { dropboxName, sendFolderOf } from "./lib/dropbox";
import { readPiece, SendError, sizeOf } from "./lib/bucketPieces";
import { accessTokenFor, OneDriveSignInError, ready } from "./oneDrive";
import { graph } from "./oneDriveFiles";

/**
 * The other way: an automation switched to "Send to OneDrive" sends each finished run's
 * files to the OneDrive of the member who switched it on, into the folder they picked or
 * "/takewon/<automation>". Files go up through a Microsoft upload session in 10 MiB
 * pieces, a number of them each turn, so a big file arrives whole without any one action
 * running long or holding much.
 */

/** One piece of a file: Microsoft wants each a whole number of 320 KiB blocks. */
export const PIECE_BYTES = 32 * 320 * 1024;
/** Pieces sent by one run of the sending action before it hands over to the next. */
const PIECES_PER_TURN = 12;

/** "/takewon/Weekly shorts" as a Graph path: "takewon/Weekly%20shorts". */
function graphPath(path: string): string {
  return path
    .split("/")
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join("/");
}

async function findMine(ctx: Pick<QueryCtx, "db">, organizationId: string, userId: string) {
  return await ctx.db
    .query("oneDriveConnections")
    .withIndex("by_member", (q) => q.eq("organizationId", organizationId).eq("userId", userId))
    .unique();
}

/** What an automation's "Send to OneDrive" switch shows. Null hides it. */
export const forAutomation = query({
  args: { automationId: v.id("automations") },
  handler: async (ctx, args) => {
    const automation = await ctx.db.get(args.automationId);
    if (!automation) return null;
    if (!(await isMember(ctx, automation.organizationId))) return null;
    const { userId } = await requireMember(ctx, automation.organizationId);
    const mineRow = await findMine(ctx, automation.organizationId, userId);
    const send = automation.oneDriveSend;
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
 * Switches an automation's finished files going to OneDrive on or off. On, they go to the
 * caller's own OneDrive, into the folder they picked or "/takewon/<automation>".
 */
export const setSend = mutation({
  args: { automationId: v.id("automations"), on: v.boolean(), folder: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const automation = await ctx.db.get(args.automationId);
    if (!automation) {
      throw new ConvexError({ code: "not_found", message: "That automation is gone." });
    }
    const { userId } = await requireMember(ctx, automation.organizationId);
    if (!args.on) {
      await ctx.db.patch(automation._id, { oneDriveSend: undefined });
      return;
    }
    const mineRow = await findMine(ctx, automation.organizationId, userId);
    if (!mineRow) {
      throw new ConvexError({
        code: "not_connected",
        message: "Connect your OneDrive in Settings first.",
      });
    }
    const folder = args.folder?.trim().replace(/\/+$/, "");
    if (folder !== undefined && folder !== "" && !folder.startsWith("/")) {
      throw new ConvexError({ code: "bad_folder", message: "A OneDrive folder starts with /." });
    }
    await ctx.db.patch(automation._id, {
      oneDriveSend: { connectionId: mineRow._id, by: userId, ...(folder ? { folder } : {}) },
    });
  },
});

/** After a run's files are kept: one send for each, when its automation is switched on. */
export const queueSends = internalMutation({
  args: { runId: v.id("runs"), keys: v.array(v.string()) },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run || run.status !== "done" || args.keys.length === 0) return;
    const automation = await ctx.db.get(run.automationId);
    const send = automation?.oneDriveSend;
    if (!automation || !send) return;
    const target = await ctx.db.get(send.connectionId);
    if (!target || target.organizationId !== run.organizationId) return;
    // A run's files are sent once, even if they are kept again later.
    const before = await ctx.db
      .query("oneDriveSends")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .first();
    if (before) return;
    const folder = sendFolderOf(send.folder, automation.name);
    for (const key of [...new Set(args.keys)].slice(0, 100)) {
      const sendId = await ctx.db.insert("oneDriveSends", {
        organizationId: run.organizationId,
        connectionId: target._id,
        runId: run._id,
        automationName: automation.name,
        key,
        name: dropboxName(key.split("/").pop() ?? "", "File"),
        size: 0,
        folder,
        status: "sending",
        offset: 0,
        createdAt: Date.now(),
      });
      await ctx.scheduler.runAfter(0, internal.oneDriveSend.sendOne, { sendId });
    }
  },
});

export const loadSend = internalQuery({
  args: { sendId: v.id("oneDriveSends") },
  handler: async (ctx, args) => {
    const send = await ctx.db.get(args.sendId);
    if (!send || send.status !== "sending") return null;
    const row = await ctx.db.get(send.connectionId);
    const storage = await storageConnection(ctx, send.organizationId);
    return { send, row, storage };
  },
});

export const patchSend = internalMutation({
  args: {
    sendId: v.id("oneDriveSends"),
    fields: v.object({
      size: v.optional(v.number()),
      offset: v.optional(v.number()),
      uploadUrlCipher: v.optional(v.string()),
      status: v.optional(v.union(v.literal("sending"), v.literal("done"), v.literal("failed"))),
      oneDrivePath: v.optional(v.string()),
      webUrl: v.optional(v.string()),
      error: v.optional(v.string()),
    }),
    // Starts the file over: Microsoft forgot the upload.
    restart: v.optional(v.boolean()),
  },
  handler: async (ctx, { sendId, fields, restart }) => {
    if (!(await ctx.db.get(sendId))) return;
    await ctx.db.patch(
      sendId,
      restart ? { ...fields, offset: 0, uploadUrlCipher: undefined } : fields,
    );
  },
});

/** Sends a failed file to OneDrive again, from the start. */
export const sendAgain = mutation({
  args: { sendId: v.id("oneDriveSends") },
  handler: async (ctx, args) => {
    const send = await ctx.db.get(args.sendId);
    if (!send) return;
    await requireMember(ctx, send.organizationId);
    if (send.status !== "failed") return;
    await ctx.db.patch(send._id, {
      status: "sending",
      offset: 0,
      uploadUrlCipher: undefined,
      error: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.oneDriveSend.sendOne, { sendId: send._id });
  },
});

function refused(response: Response, what: string): SendError {
  if (response.status === 507) {
    return new SendError("The OneDrive is full, so the file could not be added.");
  }
  if (response.status === 403) {
    return new SendError("You cannot add files to that OneDrive folder.");
  }
  return new SendError(`OneDrive did not take ${what} (HTTP ${response.status}).`);
}

/** Makes each folder on the way to `folder` that is not there yet. */
async function makeFolders(token: string, folder: string): Promise<void> {
  const parts = folder.split("/").filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const here = graphPath(parts.slice(0, i + 1).join("/"));
    const found = await graph(token, `/me/drive/root:/${here}?$select=id,folder`);
    if (found.ok) {
      await found.body?.cancel();
      continue;
    }
    if (found.status !== 404) throw refused(found, "the folder");
    const parent =
      i === 0
        ? "/me/drive/root/children"
        : `/me/drive/root:/${graphPath(parts.slice(0, i).join("/"))}:/children`;
    const made = await graph(token, parent, {
      method: "POST",
      body: JSON.stringify({
        name: parts[i],
        folder: {},
        "@microsoft.graph.conflictBehavior": "fail",
      }),
    });
    // 409: someone made it meanwhile.
    if (!made.ok && made.status !== 409) throw refused(made, "the folder");
    await made.body?.cancel();
  }
}

type LoadedSend = {
  send: Doc<"oneDriveSends">;
  row: Doc<"oneDriveConnections"> | null;
  storage: Doc<"toolkitConnections"> | null;
} | null;

type SendFields = {
  size?: number;
  offset?: number;
  uploadUrlCipher?: string;
  status?: "sending" | "done" | "failed";
  oneDrivePath?: string;
  webUrl?: string;
  error?: string;
};

type DriveItem = { name?: string; webUrl?: string; parentReference?: { path?: string } };

/** Sends one finished file to OneDrive, a number of pieces each turn. */
export const sendOne = internalAction({
  args: { sendId: v.id("oneDriveSends") },
  handler: async (ctx, args): Promise<void> => {
    const loaded: LoadedSend = await ctx.runQuery(internal.oneDriveSend.loadSend, args);
    if (!loaded) return;
    const { send, row, storage } = loaded;
    const patch = (fields: SendFields) =>
      ctx.runMutation(internal.oneDriveSend.patchSend, { sendId: send._id, fields });
    const fail = async (error: string): Promise<void> => {
      await patch({ status: "failed", error });
    };
    if (!row) return await fail("That OneDrive is no longer connected.");
    if (!storage) return await fail("The team's toolkit storage is not connected.");
    try {
      const token = await accessTokenFor(ctx, row._id);
      const link = await presign(await bucketOf(storage), "GET", send.key, 3600);
      const size = send.size > 0 ? send.size : await sizeOf(link);
      if (size === 0) return await fail("The finished file is empty.");
      if (size !== send.size) await patch({ size });

      let uploadUrl = send.uploadUrlCipher ? await decryptSecret(send.uploadUrlCipher) : null;
      if (!uploadUrl) {
        await makeFolders(token, send.folder);
        const target = graphPath(`${send.folder}/${send.name}`);
        const session = await graph(token, `/me/drive/root:/${target}:/createUploadSession`, {
          method: "POST",
          body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "rename" } }),
        });
        if (!session.ok) throw refused(session, send.name);
        uploadUrl = ((await session.json()) as { uploadUrl?: string }).uploadUrl ?? null;
        if (!uploadUrl) throw new SendError("OneDrive did not start taking the file.");
        await patch({ uploadUrlCipher: await encryptSecret(uploadUrl), offset: 0 });
      }

      let offset = send.uploadUrlCipher ? send.offset : 0;
      for (let turn = 0; turn < PIECES_PER_TURN && offset < size; turn++) {
        const end = Math.min(size, offset + PIECE_BYTES) - 1;
        const bytes = await readPiece(link, offset, end);
        // The upload address carries its own permission; no sign-in is sent with it.
        const response = await fetch(uploadUrl, {
          method: "PUT",
          headers: { "content-range": `bytes ${offset}-${end}/${size}` },
          body: bytes,
        });
        if (response.status === 404 && offset > 0) {
          // Microsoft forgot the upload (it lapses after days unused): start the file over.
          await ctx.runMutation(internal.oneDriveSend.patchSend, {
            sendId: send._id,
            fields: {},
            restart: true,
          });
          await ctx.scheduler.runAfter(0, internal.oneDriveSend.sendOne, args);
          return;
        }
        if (!response.ok) throw refused(response, send.name);
        offset = end + 1;
        if (offset >= size) {
          const item = (await response.json()) as DriveItem;
          const where = item.parentReference?.path?.replace(/^\/drive\/root:/, "") ?? send.folder;
          let folder = where;
          try {
            folder = decodeURIComponent(where);
          } catch {
            // Used as it is.
          }
          await patch({
            status: "done",
            offset,
            oneDrivePath: `${folder || ""}/${item.name ?? send.name}`,
            ...(item.webUrl ? { webUrl: item.webUrl } : {}),
          });
          return;
        }
        await response.body?.cancel();
        await patch({ offset });
      }
      await ctx.scheduler.runAfter(0, internal.oneDriveSend.sendOne, args);
    } catch (error) {
      await fail(
        error instanceof SendError || error instanceof OneDriveSignInError
          ? error.message
          : "OneDrive or the storage could not be reached.",
      );
    }
  },
});
