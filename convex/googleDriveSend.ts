import { PRODUCT_NAME } from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { accessTokenFor, DriveSignInError } from "./googleDrive";
import { isMember, requireMember } from "./lib/teamAuthz";
import { bucketOf, presign, storageConnection } from "./lib/bucket";
import { readPiece, SendError, sizeOf } from "./lib/bucketPieces";
import { dropboxName, nextPiece, PIECES_PER_TURN } from "./lib/dropbox";
import { FOLDER_MIME, isDriveId } from "./lib/googleDrive";
import { googleUrls } from "./lib/googleMeet";

/**
 * Finished files sent to Google Drive. An automation switched to "Send to Google Drive"
 * sends each finished run's files to a "takewon/<automation>" folder in the switching
 * member's Drive. The dashboard makes those folders itself, which is what Google's
 * drive.file access lets it write to. Files go up through one Drive upload session, in
 * 8 MiB pieces, a number of them each turn, so no single action runs long or holds much.
 */

/** Most files of one run sent. */
const MAX_PER_RUN = 100;

/** What an automation's "Send to Google Drive" switch shows. */
export const forAutomation = query({
  args: { automationId: v.id("automations") },
  handler: async (ctx, args) => {
    const automation = await ctx.db.get(args.automationId);
    if (!automation) return null;
    if (!(await isMember(ctx, automation.organizationId))) return null;
    const { userId } = await requireMember(ctx, automation.organizationId);
    const mine = await ctx.db
      .query("googleDriveConnections")
      .withIndex("by_member", (q) =>
        q.eq("organizationId", automation.organizationId).eq("userId", userId),
      )
      .unique();
    const send = automation.googleDriveSend;
    const target = send ? await ctx.db.get(send.connectionId) : null;
    if (!mine && !target) return null;
    return {
      on: Boolean(send && target),
      canSwitch: Boolean(mine) || Boolean(target && target.userId === userId),
      account: target?.googleName ?? mine?.googleName ?? "",
      mine: target ? target.userId === userId : true,
      folder: `${PRODUCT_NAME}/${dropboxName(automation.name)}`,
    };
  },
});

/** Switches an automation's finished files going to the caller's Google Drive on or off. */
export const setSend = mutation({
  args: { automationId: v.id("automations"), on: v.boolean() },
  handler: async (ctx, args) => {
    const automation = await ctx.db.get(args.automationId);
    if (!automation) {
      throw new ConvexError({ code: "not_found", message: "That automation is gone." });
    }
    const { userId } = await requireMember(ctx, automation.organizationId);
    if (!args.on) {
      await ctx.db.patch(automation._id, { googleDriveSend: undefined });
      return;
    }
    const mine = await ctx.db
      .query("googleDriveConnections")
      .withIndex("by_member", (q) =>
        q.eq("organizationId", automation.organizationId).eq("userId", userId),
      )
      .unique();
    if (!mine) {
      throw new ConvexError({
        code: "not_connected",
        message: "Connect your Google Drive in Settings first.",
      });
    }
    await ctx.db.patch(automation._id, {
      googleDriveSend: { connectionId: mine._id, by: userId },
    });
  },
});

/** The team's latest sends, for Settings. */
export const recent = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    if (!(await isMember(ctx, args.organizationId))) return [];
    const sends = await ctx.db
      .query("googleDriveSends")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(10);
    return sends.map((one) => ({
      _id: one._id,
      name: one.name,
      automationName: one.automationName,
      size: one.size,
      offset: one.offset,
      status: one.status,
      error: one.error ?? null,
    }));
  },
});

/** After a run's files are kept: one send for each, when its automation is switched on. */
export const queueSends = internalMutation({
  args: { runId: v.id("runs"), keys: v.array(v.string()) },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run || run.status !== "done" || args.keys.length === 0) return;
    const automation = await ctx.db.get(run.automationId);
    const send = automation?.googleDriveSend;
    if (!automation || !send) return;
    const target = await ctx.db.get(send.connectionId);
    if (!target || target.organizationId !== run.organizationId) return;
    // A run's files are sent once, even if they are kept again later.
    const before = await ctx.db
      .query("googleDriveSends")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .first();
    if (before) return;
    for (const key of [...new Set(args.keys)].slice(0, MAX_PER_RUN)) {
      const sendId = await ctx.db.insert("googleDriveSends", {
        organizationId: run.organizationId,
        connectionId: target._id,
        runId: run._id,
        automationId: automation._id,
        automationName: automation.name,
        key,
        name: dropboxName(key.split("/").pop() ?? "", "File"),
        size: 0,
        offset: 0,
        status: "sending",
        createdAt: Date.now(),
      });
      await ctx.scheduler.runAfter(0, internal.googleDriveSend.sendOne, { sendId });
    }
  },
});

export const loadSend = internalQuery({
  args: { sendId: v.id("googleDriveSends") },
  handler: async (ctx, args) => {
    const send = await ctx.db.get(args.sendId);
    if (!send || send.status !== "sending") return null;
    const row = await ctx.db.get(send.connectionId);
    const automation = await ctx.db.get(send.automationId);
    const storage = await storageConnection(ctx, send.organizationId);
    return { send, row, automation, storage };
  },
});

export const patchSend = internalMutation({
  args: {
    sendId: v.id("googleDriveSends"),
    fields: v.object({
      size: v.optional(v.number()),
      offset: v.optional(v.number()),
      sessionUrl: v.optional(v.string()),
      status: v.optional(v.union(v.literal("sending"), v.literal("done"), v.literal("failed"))),
      driveFileId: v.optional(v.string()),
      error: v.optional(v.string()),
    }),
  },
  handler: async (ctx, { sendId, fields }) => {
    if (await ctx.db.get(sendId)) await ctx.db.patch(sendId, fields);
  },
});

/** Remembers a folder the dashboard made: the "takewon" one, or an automation's own. */
export const saveFolder = internalMutation({
  args: {
    connectionId: v.id("googleDriveConnections"),
    automationId: v.optional(v.id("automations")),
    folderId: v.string(),
  },
  handler: async (ctx, args) => {
    if (!args.automationId) {
      if (await ctx.db.get(args.connectionId)) {
        await ctx.db.patch(args.connectionId, { sendRootId: args.folderId });
      }
      return;
    }
    const automation = await ctx.db.get(args.automationId);
    const send = automation?.googleDriveSend;
    if (automation && send && send.connectionId === args.connectionId) {
      await ctx.db.patch(automation._id, { googleDriveSend: { ...send, folderId: args.folderId } });
    }
  },
});

/** Sends a failed file to Google Drive again, from the start. */
export const sendAgain = mutation({
  args: { sendId: v.id("googleDriveSends") },
  handler: async (ctx, args) => {
    const send = await ctx.db.get(args.sendId);
    if (!send) return;
    await requireMember(ctx, send.organizationId);
    if (send.status !== "failed") return;
    await ctx.db.patch(send._id, {
      status: "sending",
      offset: 0,
      sessionUrl: undefined,
      error: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.googleDriveSend.sendOne, { sendId: send._id });
  },
});

async function refused(response: Response, what: string): Promise<SendError> {
  const text = await response.text().catch(() => "");
  if (text.includes("storageQuotaExceeded")) {
    return new SendError("The Google Drive is full, so the file could not be added.");
  }
  return new SendError(`Google Drive did not take ${what} (HTTP ${response.status}).`);
}

/** A folder the dashboard made earlier, if it is still there and not in the bin. */
async function stillThere(token: string, folderId: string | undefined): Promise<boolean> {
  if (!folderId || !isDriveId(folderId)) return false;
  const url = new URL(`${googleUrls().drive}/files/${folderId}`);
  url.searchParams.set("fields", "id,trashed");
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) return false;
  return !((await response.json()) as { trashed?: boolean }).trashed;
}

async function makeFolder(token: string, name: string, parent: string | null): Promise<string> {
  const url = new URL(`${googleUrls().drive}/files`);
  url.searchParams.set("fields", "id");
  const response = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}) }),
  });
  if (!response.ok) throw await refused(response, "a new folder");
  const id = ((await response.json()) as { id?: string }).id;
  if (!id) throw new SendError("Google Drive did not make the folder.");
  return id;
}

type Loaded = {
  send: Doc<"googleDriveSends">;
  row: Doc<"googleDriveConnections"> | null;
  automation: Doc<"automations"> | null;
  storage: Doc<"toolkitConnections"> | null;
} | null;

/** The automation's folder in Drive, made (with the "takewon" one above it) when missing. */
async function folderFor(
  ctx: Parameters<typeof accessTokenFor>[0],
  token: string,
  row: Doc<"googleDriveConnections">,
  automation: Doc<"automations">,
): Promise<string> {
  const known = automation.googleDriveSend?.folderId;
  if (await stillThere(token, known)) return known!;
  let root = row.sendRootId;
  if (!(await stillThere(token, root))) {
    root = await makeFolder(token, PRODUCT_NAME, null);
    await ctx.runMutation(internal.googleDriveSend.saveFolder, {
      connectionId: row._id,
      folderId: root,
    });
  }
  const folderId = await makeFolder(token, dropboxName(automation.name), root!);
  await ctx.runMutation(internal.googleDriveSend.saveFolder, {
    connectionId: row._id,
    automationId: automation._id,
    folderId,
  });
  return folderId;
}

/** Where Google says the upload got to: "bytes=0-1234" means 1,235 bytes are in. */
function offsetFrom(response: Response): number {
  const end = /bytes=0-(\d+)/.exec(response.headers.get("range") ?? "")?.[1];
  return end ? Number(end) + 1 : 0;
}

type SendFields = {
  size?: number;
  offset?: number;
  sessionUrl?: string;
  status?: "sending" | "done" | "failed";
  driveFileId?: string;
  error?: string;
};

/** Sends one finished file to Google Drive, some pieces each turn. */
export const sendOne = internalAction({
  args: { sendId: v.id("googleDriveSends") },
  handler: async (ctx, args): Promise<void> => {
    const loaded: Loaded = await ctx.runQuery(internal.googleDriveSend.loadSend, args);
    if (!loaded) return;
    const { send, row, automation, storage } = loaded;
    const patch = async (fields: SendFields): Promise<void> => {
      await ctx.runMutation(internal.googleDriveSend.patchSend, { sendId: send._id, fields });
    };
    const fail = async (error: string): Promise<void> => await patch({ status: "failed", error });
    if (!row) return await fail("That Google Drive is no longer connected.");
    if (!automation) return await fail("That automation is gone.");
    if (!storage) return await fail("The team's toolkit storage is not connected.");
    try {
      const token = await accessTokenFor(ctx, row._id);
      const link = await presign(await bucketOf(storage), "GET", send.key, 3600);
      const size = send.size > 0 ? send.size : await sizeOf(link);
      if (size <= 0) throw new SendError("The finished file is empty.");
      if (size !== send.size) await patch({ size });
      let sessionUrl = send.sessionUrl;
      let offset = send.offset;
      if (!sessionUrl) {
        const parent = await folderFor(ctx, token, row, automation);
        const start = new URL(`${googleUrls().driveUpload}/files`);
        start.searchParams.set("uploadType", "resumable");
        start.searchParams.set("supportsAllDrives", "true");
        start.searchParams.set("fields", "id");
        const opened = await fetch(start, {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json; charset=UTF-8",
            "x-upload-content-length": String(size),
          },
          body: JSON.stringify({ name: send.name, parents: [parent] }),
        });
        sessionUrl = opened.headers.get("location") ?? undefined;
        if (!opened.ok || !sessionUrl) throw await refused(opened, send.name);
        offset = 0;
        await patch({ sessionUrl, offset });
      }
      for (let turn = 0; turn < PIECES_PER_TURN; turn++) {
        const piece = nextPiece(offset, size);
        if (!piece) break;
        const bytes = await readPiece(link, piece.start, piece.end);
        const response = await fetch(sessionUrl, {
          method: "PUT",
          headers: { "content-range": `bytes ${piece.start}-${piece.end}/${size}` },
          body: bytes,
        });
        if (response.status === 200 || response.status === 201) {
          const id = ((await response.json()) as { id?: string }).id;
          await patch({ status: "done", offset: size, ...(id ? { driveFileId: id } : {}) });
          return;
        }
        if (response.status === 404 || response.status === 410) {
          // Google forgot the upload (they last a week): start it over next turn.
          await ctx.runMutation(internal.googleDriveSend.restart, { sendId: send._id });
          await ctx.scheduler.runAfter(0, internal.googleDriveSend.sendOne, args);
          return;
        }
        if (response.status !== 308) throw await refused(response, send.name);
        offset = offsetFrom(response);
        await patch({ offset });
      }
      await ctx.scheduler.runAfter(0, internal.googleDriveSend.sendOne, args);
    } catch (error) {
      await fail(
        error instanceof SendError || error instanceof DriveSignInError
          ? error.message
          : "Google Drive or the storage could not be reached.",
      );
    }
  },
});

export const restart = internalMutation({
  args: { sendId: v.id("googleDriveSends") },
  handler: async (ctx, args) => {
    if (await ctx.db.get(args.sendId)) {
      await ctx.db.patch(args.sendId, { sessionUrl: undefined, offset: 0 });
    }
  },
});
