import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "../_generated/server";
import { requireMember } from "../lib/teamAuthz";
import { runToSend, sendSwitch, setSendSwitch } from "../lib/driveSend";
import { bucketOf, presign, storageConnection } from "../lib/bucket";
import { decryptSecret, encryptSecret } from "../lib/crypto";
import { dropboxName, sendFolderOf } from "../lib/dropbox";
import { readPiece, SendError, sizeOf } from "../lib/bucketPieces";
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

/** What an automation's "Send to OneDrive" switch shows. Null hides it. */
export const forAutomation = query({
  args: { automationId: v.id("automations") },
  handler: async (ctx, args) =>
    ready()
      ? await sendSwitch(ctx, "oneDrive", args.automationId, (picked, automation) =>
          sendFolderOf(picked, automation.name),
        )
      : null,
});

/**
 * Switches an automation's finished files going to OneDrive on or off. On, they go to the
 * caller's own OneDrive, into the folder they picked or "/takewon/<automation>".
 */
export const setSend = mutation({
  args: { automationId: v.id("automations"), on: v.boolean(), folder: v.optional(v.string()) },
  handler: async (ctx, args) => await setSendSwitch(ctx, "oneDrive", args),
});

/** After a run's files are kept: one send for each, when its automation is switched on. */
export const queueSends = internalMutation({
  args: { runId: v.id("runs"), keys: v.array(v.string()) },
  handler: async (ctx, args) => {
    const found = await runToSend(ctx, "oneDrive", args);
    if (!found) return;
    const { run, automation, send, target } = found;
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
      await ctx.scheduler.runAfter(0, internal.integrations.oneDriveSend.sendOne, { sendId });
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
    await ctx.scheduler.runAfter(0, internal.integrations.oneDriveSend.sendOne, {
      sendId: send._id,
    });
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

type Patch = (fields: SendFields) => Promise<unknown>;

/** Where a sent file ended up in OneDrive, as "/folder/name". */
export function sentPath(item: DriveItem, send: { folder: string; name: string }): string {
  const where = item.parentReference?.path?.replace(/^\/drive\/root:/, "") ?? send.folder;
  let folder = where;
  try {
    folder = decodeURIComponent(where);
  } catch {
    // Used as it is.
  }
  return `${folder || ""}/${item.name ?? send.name}`;
}

/** The upload address of the send, starting an upload session when it has none. */
async function uploadUrlOf(
  token: string,
  send: Doc<"oneDriveSends">,
  patch: Patch,
): Promise<string> {
  const kept = send.uploadUrlCipher ? await decryptSecret(send.uploadUrlCipher) : null;
  if (kept) return kept;
  await makeFolders(token, send.folder);
  const target = graphPath(`${send.folder}/${send.name}`);
  const session = await graph(token, `/me/drive/root:/${target}:/createUploadSession`, {
    method: "POST",
    body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "rename" } }),
  });
  if (!session.ok) throw refused(session, send.name);
  const uploadUrl = ((await session.json()) as { uploadUrl?: string }).uploadUrl;
  if (!uploadUrl) throw new SendError("OneDrive did not start taking the file.");
  await patch({ uploadUrlCipher: await encryptSecret(uploadUrl), offset: 0 });
  return uploadUrl;
}

type Upload = { send: Doc<"oneDriveSends">; link: string; uploadUrl: string; size: number };

/**
 * Sends this turn's pieces. "restart" when Microsoft forgot the upload, "done" when the
 * file arrived whole, "more" when pieces are left for the next turn.
 */
async function sendPieces(
  { send, link, uploadUrl, size }: Upload,
  patch: Patch,
): Promise<"restart" | "done" | "more"> {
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
    // Microsoft forgot the upload (it lapses after days unused): start the file over.
    if (response.status === 404 && offset > 0) return "restart";
    if (!response.ok) throw refused(response, send.name);
    offset = end + 1;
    if (offset >= size) {
      const item = (await response.json()) as DriveItem;
      await patch({
        status: "done",
        offset,
        oneDrivePath: sentPath(item, send),
        ...(item.webUrl ? { webUrl: item.webUrl } : {}),
      });
      return "done";
    }
    await response.body?.cancel();
    await patch({ offset });
  }
  return "more";
}

const sendErrorText = (error: unknown) =>
  error instanceof SendError || error instanceof OneDriveSignInError
    ? error.message
    : "OneDrive or the storage could not be reached.";

/** Sends one finished file to OneDrive, a number of pieces each turn. */
export const sendOne = internalAction({
  args: { sendId: v.id("oneDriveSends") },
  handler: async (ctx, args): Promise<void> => {
    const loaded: LoadedSend = await ctx.runQuery(
      internal.integrations.oneDriveSend.loadSend,
      args,
    );
    if (!loaded) return;
    const { send, row, storage } = loaded;
    const patch = (fields: SendFields) =>
      ctx.runMutation(internal.integrations.oneDriveSend.patchSend, { sendId: send._id, fields });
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
      const uploadUrl = await uploadUrlOf(token, send, patch);
      const sent = await sendPieces({ send, link, uploadUrl, size }, patch);
      if (sent === "done") return;
      if (sent === "restart") {
        await ctx.runMutation(internal.integrations.oneDriveSend.patchSend, {
          sendId: send._id,
          fields: {},
          restart: true,
        });
      }
      await ctx.scheduler.runAfter(0, internal.integrations.oneDriveSend.sendOne, args);
    } catch (error) {
      await fail(sendErrorText(error));
    }
  },
});
