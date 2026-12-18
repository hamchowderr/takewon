import {
  BRAND_FOLDER,
  type EditStrength,
  MAX_FILE_BYTES,
  MAX_FILE_TEXT,
  MAX_PARTS,
  planParts,
  readFileDetails,
  readUploadRef,
  uploadKind,
  type PartsPlan,
  UPLOADS_FOLDER,
} from "@takewon/automation-core";
import { callStep, getStep } from "@takewon/step-catalog";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  action,
  internalAction,
  type ActionCtx,
  internalMutation,
  internalQuery,
  mutation,
  type MutationCtx,
  query,
} from "./_generated/server";
import { MANAGER_ROLES, requireMember } from "./lib/teamAuthz";
import { editStyleChoiceValidator, editStyleEntryOf } from "./lib/editStyles";
import {
  abortParts,
  BucketError,
  bucketForFile,
  bucketOf,
  completeParts,
  keyExists,
  presign,
  presignMany,
  signParts,
  startPartsUpload,
  storageConnection,
  type Bucket,
  type StoredOn,
} from "./lib/bucket";
import { addUploadToLibrary, deleteLibraryItem } from "./lib/library";
import { freeUploadKey } from "./lib/uploadKeys";
import { reuseKnownWork } from "./sameFiles";
import { fileDetailsValidator } from "./tables/validators";

const UPLOAD_LINK_SECONDS = 60 * 60;
// The longest a signed link may live (SigV4 limit). Long enough for a job to fetch it.
const READ_LINK_SECONDS = 7 * 24 * 60 * 60;
// Parts are signed in batches as the browser goes, so links never sit unused for long.
const MAX_PARTS_PER_SIGN = 100;
// Previews in the Library: long enough for a working session, then asked for again.
const PREVIEW_LINK_SECONDS = 6 * 60 * 60;
const MAX_PREVIEW_LINKS = 25;

const NO_STORAGE = "Connect your toolkit first, so there is somewhere for your files to go.";

/** The apps the desktop app brings files in from, each its own folder in Uploads. */
export const FROM_COMPUTER = [
  "Zoom",
  "OBS",
  "Screen Recordings",
  "CapCut",
  "Downloads",
  "Google Drive",
  "OneDrive",
  "Dropbox",
  "iCloud Drive",
  "This Computer",
] as const;
const fromComputerValidator = v.union(...FROM_COMPUTER.map((name) => v.literal(name)));

/** What the browser needs to send a new upload: one link, or the plan for sending it in parts. */
export const sendPlanValidator = {
  uploadUrl: v.union(v.null(), v.string()),
  parts: v.union(v.null(), v.object({ partSize: v.number(), partCount: v.number() })),
};

/** Refuses a size the bucket cannot take. */
export function checkUploadSize(size: number) {
  if (!(size > 0) || size > MAX_FILE_BYTES) {
    throw new ConvexError({ code: "too_large", message: `Files can be up to ${MAX_FILE_TEXT}.` });
  }
}

/**
 * Gets a new upload ready to send: a PUT link for a small file, or an upload in parts for a
 * big one (its parts are signed later, a batch at a time).
 */
export async function prepareSend(
  bucket: Bucket,
  key: string,
  size: number,
  contentType: string,
  // In parts whatever the size: a copy made here, a part at a time, never holds the
  // whole file (an action has little memory).
  inParts = false,
): Promise<{ uploadUrl: string | null; parts: PartsPlan | null; partsUploadId: string | null }> {
  const parts = planParts(size) ?? (inParts ? { partSize: size, partCount: 1 } : null);
  if (!parts) {
    return {
      uploadUrl: await presign(bucket, "PUT", key, UPLOAD_LINK_SECONDS),
      parts,
      partsUploadId: null,
    };
  }
  return {
    uploadUrl: null,
    parts,
    partsUploadId: await startPartsUpload(bucket, key, contentType),
  };
}

/**
 * The team's bucket, as its toolkit reports it. Null until a toolkit is connected: files
 * go to the toolkit's own bucket, so there is nothing else to set up.
 */
export const get = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const connection = await storageConnection(ctx, args.organizationId);
    if (!connection?.storage) return null;
    return {
      bucket: connection.storage.bucket,
      publicUrl: connection.storage.publicUrl,
      baseUrl: connection.baseUrl,
    };
  },
});

/**
 * Starts an upload: records the file and returns a one-time link the browser sends the
 * bytes to. The file never passes through this app's servers.
 */
export const startUpload = action({
  args: {
    organizationId: v.string(),
    fileName: v.string(),
    contentType: v.string(),
    size: v.number(),
    // "brand" for a logo or music track: kept for steps to use, never starts an automation.
    // "chat" for a file attached in the agent chat: kept in Uploads/Chat/ for the agent,
    // never starts an automation.
    purpose: v.optional(v.union(v.literal("brand"), v.literal("chat"))),
    // Automations that run on every upload, unticked for this one in "On this upload".
    skipAutomations: v.optional(v.array(v.id("automations"))),
    // "Brand: Me" picked in "On this upload": runs on it that are not for a client use
    // the sender's own kit.
    brandAsMe: v.optional(v.boolean()),
    // The edit style picked in "On this upload" for the files sent now.
    editStyle: v.optional(editStyleChoiceValidator),
    // Sent by the desktop app from a folder another app saves to (Zoom, OBS, Google
    // Drive...): kept in Uploads/<that app>/, and skipped when the team already has it.
    fromComputer: v.optional(fromComputerValidator),
  },
  returns: v.object({ uploadId: v.id("uploads"), ...sendPlanValidator }),
  handler: async (
    ctx,
    args,
  ): Promise<{
    uploadId: Doc<"uploads">["_id"];
    uploadUrl: string | null;
    parts: PartsPlan | null;
  }> => {
    const { userId } = await ctx.runQuery(internal.storage.authorize, {
      organizationId: args.organizationId,
      managersOnly: false,
    });
    return await startUploadAs(ctx, { ...args, userId });
  },
});

/** A chat app an upload came from, through the upload page the agent sent (chatUploads.ts). */
export type UploadSource = "slack" | "discord" | "telegram" | "teams_chat";

/**
 * Starts an upload for someone already known to be on the team: records the file and
 * gets the one-time link (or the plan for parts) the bytes go to.
 */
export async function startUploadAs(
  ctx: ActionCtx,
  args: {
    organizationId: string;
    userId: string;
    fileName: string;
    contentType: string;
    size: number;
    purpose?: "brand" | "chat";
    skipAutomations?: Doc<"automations">["_id"][];
    brandAsMe?: boolean;
    editStyle?: { id: string; strength: EditStrength };
    source?: UploadSource;
    inParts?: boolean;
    fromComputer?: (typeof FROM_COMPUTER)[number];
  },
): Promise<{ uploadId: Doc<"uploads">["_id"]; uploadUrl: string | null; parts: PartsPlan | null }> {
  checkUploadSize(args.size);
  const storage = await ctx.runQuery(internal.storage.load, {
    organizationId: args.organizationId,
  });
  if (!storage) throw new ConvexError({ code: "no_storage", message: NO_STORAGE });
  if (args.fromComputer) {
    const already: boolean = await ctx.runQuery(internal.storage.hasSameSize, {
      organizationId: args.organizationId,
      size: args.size,
    });
    if (already) {
      throw new ConvexError({
        code: "already_in",
        message: "A file of exactly this size is already in Uploads.",
      });
    }
  }
  // Inside the team's own folder, like every key (see lib/bucket.ts).
  // Its own name, in Uploads (brand files in Brand), never on top of another file.
  const key: string = await ctx.runQuery(internal.storage.freeKey, {
    organizationId: args.organizationId,
    folder:
      args.purpose === "brand"
        ? BRAND_FOLDER
        : args.purpose === "chat"
          ? `${UPLOADS_FOLDER}Chat/`
          : args.fromComputer
            ? `${UPLOADS_FOLDER}${args.fromComputer}/`
            : UPLOADS_FOLDER,
    fileName: args.fileName,
  });
  const contentType = args.contentType || "application/octet-stream";
  const plan = await prepareSend(
    await bucketOf(storage),
    key,
    args.size,
    contentType,
    args.inParts,
  );
  const uploadId = await ctx.runMutation(internal.storage.recordUpload, {
    organizationId: args.organizationId,
    key,
    fileName: args.fileName.slice(0, 200),
    contentType,
    size: args.size,
    createdBy: args.userId,
    ...(args.purpose ? { purpose: args.purpose } : {}),
    ...(args.source ? { source: args.source } : {}),
    ...(plan.partsUploadId ? { partsUploadId: plan.partsUploadId } : {}),
    ...(args.skipAutomations?.length
      ? { skipAutomations: args.skipAutomations.slice(0, 100) }
      : {}),
    ...(args.brandAsMe && args.purpose !== "brand" ? { brandUserId: args.userId } : {}),
    ...(args.editStyle ? { editStyle: args.editStyle } : {}),
  });
  return { uploadId, uploadUrl: plan.uploadUrl, parts: plan.parts };
}

/** The bucket and parts upload behind an upload still being sent in parts. */
export async function partsOfUpload(ctx: ActionCtx, upload: Doc<"uploads">) {
  if (upload.status !== "uploading" || !upload.partsUploadId) {
    throw new ConvexError({
      code: "not_uploading",
      message: "This file is not being sent in parts.",
    });
  }
  const storage = await ctx.runQuery(internal.storage.load, {
    organizationId: upload.organizationId,
  });
  if (!storage) throw new ConvexError({ code: "no_storage", message: NO_STORAGE });
  return { upload, partsUploadId: upload.partsUploadId, bucket: await bucketOf(storage) };
}

/** PUT links for the next parts of a file being sent in parts. */
export const signUploadParts = action({
  args: { uploadId: v.id("uploads"), partNumbers: v.array(v.number()) },
  returns: v.array(v.object({ partNumber: v.number(), url: v.string() })),
  handler: async (ctx, args): Promise<{ partNumber: number; url: string }[]> => {
    const upload = await ctx.runQuery(internal.storage.loadUpload, { uploadId: args.uploadId });
    return await signPartsOf(ctx, upload, args.partNumbers);
  },
});

/** PUT links for the next parts of an upload whose caller is already checked. */
export async function signPartsOf(
  ctx: ActionCtx,
  found: Doc<"uploads">,
  partNumbers: number[],
): Promise<{ partNumber: number; url: string }[]> {
  if (partNumbers.length === 0 || partNumbers.length > MAX_PARTS_PER_SIGN) {
    throw new ConvexError({
      code: "invalid_input",
      message: `Ask for 1 to ${MAX_PARTS_PER_SIGN} parts at a time.`,
    });
  }
  const { upload, partsUploadId, bucket } = await partsOfUpload(ctx, found);
  const plan = planParts(upload.size);
  const most = Math.min(plan?.partCount ?? 0, MAX_PARTS);
  for (const number of partNumbers) {
    if (!Number.isInteger(number) || number < 1 || number > most) {
      throw new ConvexError({
        code: "invalid_input",
        message: `This file has parts 1 to ${most}.`,
      });
    }
  }
  return await signParts(bucket, upload.key, partsUploadId, partNumbers, UPLOAD_LINK_SECONDS);
}

/** Joins the parts the browser sent into the file. Then `finishUpload` marks it ready. */
export const completeUploadParts = action({
  args: {
    uploadId: v.id("uploads"),
    parts: v.array(v.object({ partNumber: v.number(), etag: v.string() })),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const upload = await ctx.runQuery(internal.storage.loadUpload, { uploadId: args.uploadId });
    await joinPartsOf(ctx, upload, args.parts);
    return null;
  },
});

/** Joins an upload's parts, for a caller already checked. */
export async function joinPartsOf(
  ctx: ActionCtx,
  found: Doc<"uploads">,
  parts: { partNumber: number; etag: string }[],
): Promise<void> {
  const { upload, partsUploadId, bucket } = await partsOfUpload(ctx, found);
  const plan = planParts(upload.size);
  const numbers = new Set(parts.map((part) => part.partNumber));
  if (!plan || parts.length !== plan.partCount || numbers.size !== plan.partCount) {
    throw new ConvexError({
      code: "invalid_input",
      message: "Every part has to be sent before the file can be put together.",
    });
  }
  try {
    await completeParts(bucket, upload.key, partsUploadId, parts);
  } catch (error) {
    // A join that outlasted the request may still have finished, and asking again then
    // finds the parts gone: a file already whole in the bucket counts as joined.
    if (!(await keyExists(bucket, upload.key).catch(() => false))) throw error;
  }
  await ctx.runMutation(internal.storage.partsJoined, { uploadId: upload._id });
}

/**
 * Copies a file from another service into an upload started `inParts`, a part at a time
 * as it arrives, so the whole file is never held at once. Then the parts are joined; the
 * caller marks it ready. Parts are 8 MiB (the bucket takes 5 MiB and up, the last any size).
 */
export async function copyIntoUpload(
  ctx: ActionCtx,
  found: Doc<"uploads">,
  body: ReadableStream<Uint8Array>,
): Promise<void> {
  const { upload, partsUploadId, bucket } = await partsOfUpload(ctx, found);
  const sent: { partNumber: number; etag: string }[] = [];
  const reader = body.getReader();
  let held: Uint8Array[] = [];
  let heldBytes = 0;
  let total = 0;
  const sendHeld = async () => {
    const part = new Uint8Array(heldBytes);
    let at = 0;
    for (const piece of held) {
      part.set(piece, at);
      at += piece.length;
    }
    held = [];
    heldBytes = 0;
    const partNumber = sent.length + 1;
    if (partNumber > MAX_PARTS) {
      throw new ConvexError({ code: "too_large", message: `Files can be up to ${MAX_FILE_TEXT}.` });
    }
    const [link] = await signParts(
      bucket,
      upload.key,
      partsUploadId,
      [partNumber],
      UPLOAD_LINK_SECONDS,
    );
    const answer = await fetch(link!.url, {
      method: "PUT",
      body: part,
      signal: AbortSignal.timeout(120_000),
    });
    const etag = answer.headers.get("etag");
    if (!answer.ok || !etag) {
      throw new ConvexError({ code: "upload_failed", message: "The bucket did not take a part." });
    }
    sent.push({ partNumber, etag });
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    held.push(value);
    heldBytes += value.length;
    total += value.length;
    if (total > MAX_FILE_BYTES) {
      throw new ConvexError({ code: "too_large", message: `Files can be up to ${MAX_FILE_TEXT}.` });
    }
    if (heldBytes >= COPY_PART_BYTES) await sendHeld();
  }
  if (heldBytes > 0 || sent.length === 0) await sendHeld();
  await completeParts(bucket, upload.key, partsUploadId, sent);
  await ctx.runMutation(internal.storage.partsCopied, { uploadId: upload._id, size: total });
}

const COPY_PART_BYTES = 8 * 1024 * 1024;

/** A copied file's parts are joined: its size is what actually arrived. */
export const partsCopied = internalMutation({
  args: { uploadId: v.id("uploads"), size: v.number() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.uploadId, { partsUploadId: undefined, size: args.size });
  },
});

/** Stops sending a file: drops the parts already sent and the upload's record. */
export const cancelUpload = action({
  args: { uploadId: v.id("uploads") },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const upload = await ctx.runQuery(internal.storage.loadUpload, { uploadId: args.uploadId });
    await cancelUploadOf(ctx, upload);
    return null;
  },
});

/** Drops an upload still being sent, for a caller already checked. */
export async function cancelUploadOf(ctx: ActionCtx, upload: Doc<"uploads">): Promise<void> {
  if (upload.status !== "uploading") return;
  if (upload.partsUploadId) {
    const storage = await ctx.runQuery(internal.storage.load, {
      organizationId: upload.organizationId,
    });
    if (storage) {
      try {
        await abortParts(await bucketOf(storage), upload.key, upload.partsUploadId);
      } catch {
        // The bucket drops unfinished parts on its own in time; the record still goes.
      }
    }
  }
  await ctx.runMutation(internal.storage.dropUnfinished, { uploadId: upload._id });
}

export const partsJoined = internalMutation({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.uploadId, { partsUploadId: undefined });
  },
});

export const dropUnfinished = internalMutation({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (upload?.status === "uploading") await ctx.db.delete(args.uploadId);
  },
});

/** Marks an upload as finished once the browser has sent every byte. */
export const finishUpload = mutation({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (!upload) return;
    await requireMember(ctx, upload.organizationId);
    await finishReady(ctx, upload);
  },
});

/**
 * Marks a sent upload ready, for a caller already checked: it joins the content library,
 * its details are read, and automations set to run on an upload start.
 */
export async function finishReady(ctx: MutationCtx, upload: Doc<"uploads">): Promise<void> {
  if (upload.status === "ready") return;
  if (upload.partsUploadId) {
    // Sent in parts: the parts must be put together (completeUploadParts) first.
    throw new ConvexError({
      code: "not_joined",
      message: "The file's parts are not put together yet.",
    });
  }
  await ctx.db.patch(upload._id, { status: "ready" });
  // Every file someone brings in joins the content library, with its short ID.
  await addUploadToLibrary(ctx, { ...upload, status: "ready" });
  // Reads the file's details, then starts any automation set to run on an upload.
  await ctx.scheduler.runAfter(0, internal.storage.readDetails, { uploadId: upload._id });
}

/** Removes the record of an upload. The file itself stays in the team's bucket. */
export const removeUpload = mutation({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (!upload) return;
    await requireMember(ctx, upload.organizationId);
    const item = await ctx.db
      .query("libraryItems")
      .withIndex("by_upload", (q) => q.eq("uploadId", args.uploadId))
      .first();
    if (item) await deleteLibraryItem(ctx, item._id);
    await ctx.db.delete(args.uploadId);
  },
});

export const listUploads = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const uploads = await ctx.db
      .query("uploads")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(100);
    // Each one's place in the library, where its transcript, SRT and VTT are read.
    const items = await Promise.all(
      uploads.map((upload) =>
        ctx.db
          .query("libraryItems")
          .withIndex("by_upload", (q) => q.eq("uploadId", upload._id))
          .first(),
      ),
    );
    return uploads.map((upload, index) => ({
      _id: upload._id,
      _creationTime: upload._creationTime,
      fileName: upload.fileName,
      // Where it is in the team's storage, for deleting it from there.
      key: upload.key,
      contentType: upload.contentType,
      size: upload.size,
      status: upload.status,
      purpose: upload.purpose ?? null,
      source: upload.source ?? null,
      sourceUrl: upload.sourceUrl ?? null,
      sharedBy: upload.sharedBy ?? null,
      details: upload.details ?? null,
      libraryItemId: items[index]?._id ?? null,
      transcript: items[index]?.transcript?.status ?? null,
    }));
  },
});

/**
 * The names of some of the team's uploads, for showing the files settings point at. An
 * upload that was removed, or never finished, comes back with no name.
 */
export const uploadNames = query({
  args: { organizationId: v.string(), ids: v.array(v.string()) },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const names: { id: string; fileName: string | null }[] = [];
    for (const raw of args.ids.slice(0, 100)) {
      const id = ctx.db.normalizeId("uploads", raw);
      const upload = id ? await ctx.db.get(id) : null;
      const there =
        upload && upload.organizationId === args.organizationId && upload.status === "ready";
      names.push({ id: raw, fileName: there ? upload.fileName : null });
    }
    return names;
  },
});

/** A link the toolkit can fetch the file from, good for seven days. */
export const linkFor = action({
  args: { uploadId: v.id("uploads") },
  returns: v.string(),
  handler: async (ctx, args): Promise<string> => {
    const upload = await ctx.runQuery(internal.storage.loadUpload, { uploadId: args.uploadId });
    const storage = await ctx.runQuery(internal.storage.load, {
      organizationId: upload.organizationId,
    });
    if (!storage) throw new ConvexError({ code: "no_storage", message: NO_STORAGE });
    try {
      return await presign(
        await bucketForFile(storage, upload),
        "GET",
        upload.key,
        READ_LINK_SECONDS,
      );
    } catch (error) {
      // The link is made by the toolkit, so a toolkit that is down stops a run here. Say so.
      if (error instanceof BucketError) {
        throw new ConvexError({ code: "toolkit", message: error.message });
      }
      throw error;
    }
  },
});

/**
 * Links the Library plays and shows files from, for the uploads on screen. Only finished
 * videos, sounds and pictures of the caller's own team get one; anything else is left out.
 */
export const previewLinks = action({
  args: { organizationId: v.string(), uploadIds: v.array(v.id("uploads")) },
  returns: v.array(v.object({ uploadId: v.id("uploads"), url: v.string() })),
  handler: async (ctx, args): Promise<{ uploadId: Doc<"uploads">["_id"]; url: string }[]> => {
    if (args.uploadIds.length > MAX_PREVIEW_LINKS) {
      throw new ConvexError({
        code: "too_many",
        message: `Ask for up to ${MAX_PREVIEW_LINKS} previews at a time.`,
      });
    }
    const targets = await ctx.runQuery(internal.storage.previewTargets, args);
    if (targets.length === 0) return [];
    const storage = await ctx.runQuery(internal.storage.load, {
      organizationId: args.organizationId,
    });
    if (!storage) return [];
    // Files on the same storage are signed together, in one request to the toolkit.
    const groups = new Map<string, { bucket: Bucket; targets: typeof targets }>();
    for (const target of targets) {
      const on = target.storedOn ? JSON.stringify(target.storedOn) : "";
      let group = groups.get(on);
      if (!group) {
        try {
          group = { bucket: await bucketForFile(storage, target), targets: [] };
        } catch {
          // A file on a storage the team can no longer reach shows without a preview.
          continue;
        }
        groups.set(on, group);
      }
      group.targets.push(target);
    }
    const links: { uploadId: Doc<"uploads">["_id"]; url: string }[] = [];
    for (const group of groups.values()) {
      try {
        const urls = await presignMany(
          group.bucket,
          group.targets.map((target) => target.key),
          PREVIEW_LINK_SECONDS,
        );
        group.targets.forEach((target, index) =>
          links.push({ uploadId: target.uploadId, url: urls[index] }),
        );
      } catch {
        // The toolkit could not sign: these files show without a preview.
      }
    }
    return links;
  },
});

/** The keys behind the uploads asked for, once the caller is checked as a team member. */
export const previewTargets = internalQuery({
  args: { organizationId: v.string(), uploadIds: v.array(v.id("uploads")) },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const targets: { uploadId: Doc<"uploads">["_id"]; key: string; storedOn?: StoredOn }[] = [];
    for (const uploadId of new Set(args.uploadIds)) {
      const upload = await ctx.db.get(uploadId);
      if (!upload || upload.organizationId !== args.organizationId) continue;
      if (upload.status !== "ready") continue;
      if (uploadKind(upload.contentType, upload.details) === "other") continue;
      targets.push({
        uploadId,
        key: upload.key,
        ...(upload.storedOn ? { storedOn: upload.storedOn } : {}),
      });
    }
    return targets;
  },
});

// Internal: only reachable from the actions above.

export const authorize = internalQuery({
  args: { organizationId: v.string(), managersOnly: v.boolean() },
  handler: async (ctx, args) => {
    return await requireMember(
      ctx,
      args.organizationId,
      args.managersOnly ? MANAGER_ROLES : undefined,
    );
  },
});

/** The toolkit connection the team's files go through, or null. */
export const load = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    return await storageConnection(ctx, args.organizationId);
  },
});

export const loadUpload = internalQuery({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (!upload) throw new ConvexError({ code: "not_found", message: "Upload not found." });
    await requireMember(ctx, upload.organizationId);
    return upload;
  },
});

/** What `readDetails` needs: the upload and the toolkit that keeps it and reads it. */
export const loadForDetails = internalQuery({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (!upload || upload.status !== "ready") return null;
    return { upload, connection: await storageConnection(ctx, upload.organizationId) };
  },
});

export const saveDetails = internalMutation({
  args: { uploadId: v.id("uploads"), details: fileDetailsValidator },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (!upload) return;
    await ctx.db.patch(args.uploadId, {
      details: args.details,
      // A video from a link comes in before its size is known.
      ...(upload.size === 0 && args.details.filesize ? { size: args.details.filesize } : {}),
    });
    // The library's copy goes with it, and the details may say better what kind it is.
    const item = await ctx.db
      .query("libraryItems")
      .withIndex("by_upload", (q) => q.eq("uploadId", args.uploadId))
      .first();
    if (item) {
      await ctx.db.patch(item._id, {
        details: args.details,
        kind: uploadKind(upload.contentType, args.details),
      });
    }
  },
});

/**
 * Has the toolkit read a finished upload (length, picture size, sound, format) and keeps
 * what it finds with the upload. Then starts the automations waiting for an upload, so a
 * run begins with the details in hand. A file the toolkit cannot read still starts them.
 */
export const readDetails = internalAction({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const found = await ctx.runQuery(internal.storage.loadForDetails, args);
    if (!found) return;
    const { upload, connection } = found;
    const step = getStep("media-metadata");
    try {
      if (connection && step) {
        const bucket = await bucketOf(connection);
        const answer = (await callStep(
          bucket,
          step,
          {
            media_url: await presign(
              await bucketForFile(connection, upload),
              "GET",
              upload.key,
              READ_LINK_SECONDS,
            ),
          },
          { signal: AbortSignal.timeout(60_000) },
        )) as { response?: unknown } | null;
        const details = readFileDetails(answer?.response);
        if (details) await ctx.runMutation(internal.storage.saveDetails, { ...args, details });
      }
    } catch {
      // Details are a help, not a need: the upload is fine without them.
    }
    // The very same file brought in before: its words are copied, not heard again, before
    // any automation starts on it.
    await reuseKnownWork(ctx, upload._id);
    // A video brought in from a link to copy its look is studied now.
    if (upload.source === "link") {
      await ctx.runMutation(internal.links.detailsRead, { uploadId: upload._id });
    }
    // A logo or music track is kept for steps to use, a page recording is material for an
    // edit, and a chat file is for the agent: none starts an automation.
    if (!upload.purpose) {
      await ctx.runAction(internal.automations.uploadFinished, args);
    }
  },
});

/** An upload by id for a job being sent, checked against the team that owns the job. */
export const uploadForTeam = internalQuery({
  args: { uploadId: v.string(), organizationId: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("uploads", args.uploadId);
    const upload = id ? await ctx.db.get(id) : null;
    if (!upload || upload.organizationId !== args.organizationId) return null;
    return { key: upload.key, ...(upload.storedOn ? { storedOn: upload.storedOn } : {}) };
  },
});

export class UploadLinkError extends Error {}

/**
 * Swaps every "upload:<id>" pointer inside a job's input for a fresh link the toolkit can
 * fetch. Settings keep the pointer, because a signed link stops working after a week.
 */
export async function withUploadLinks(
  ctx: ActionCtx,
  organizationId: string,
  input: unknown,
): Promise<unknown> {
  const ids = new Set<string>();
  const find = (value: unknown) => {
    const id = readUploadRef(value);
    if (id) ids.add(id);
    else if (Array.isArray(value)) value.forEach(find);
    else if (value && typeof value === "object") Object.values(value).forEach(find);
  };
  find(input);
  if (ids.size === 0) return input;

  const storage = await ctx.runQuery(internal.storage.load, { organizationId });
  if (!storage) throw new UploadLinkError(NO_STORAGE);
  const links = new Map<string, string>();
  for (const uploadId of ids) {
    const upload = await ctx.runQuery(internal.storage.uploadForTeam, { uploadId, organizationId });
    if (!upload) {
      throw new UploadLinkError("A file this step uses is no longer in your uploads.");
    }
    links.set(
      uploadId,
      await presign(await bucketForFile(storage, upload), "GET", upload.key, READ_LINK_SECONDS),
    );
  }
  const swap = (value: unknown): unknown => {
    const id = readUploadRef(value);
    if (id) return links.get(id);
    if (Array.isArray(value)) return value.map(swap);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, swap(item)]));
    }
    return value;
  };
  return swap(input);
}

export const recordUpload = internalMutation({
  args: {
    organizationId: v.string(),
    key: v.string(),
    fileName: v.string(),
    contentType: v.string(),
    size: v.number(),
    createdBy: v.string(),
    purpose: v.optional(v.union(v.literal("brand"), v.literal("chat"))),
    source: v.optional(
      v.union(
        v.literal("slack"),
        v.literal("discord"),
        v.literal("telegram"),
        v.literal("teams_chat"),
      ),
    ),
    partsUploadId: v.optional(v.string()),
    skipAutomations: v.optional(v.array(v.id("automations"))),
    brandUserId: v.optional(v.string()),
    editStyle: v.optional(editStyleChoiceValidator),
  },
  handler: async (ctx, args) => {
    if (args.editStyle) {
      const entry = await editStyleEntryOf(ctx, args.organizationId, args.editStyle.id);
      if (entry?.kind !== "edit_style") {
        throw new ConvexError({
          code: "invalid_input",
          message: "That edit style is not in your library.",
        });
      }
    }
    return await ctx.db.insert("uploads", { ...args, status: "uploading" });
  },
});

/**
 * Deletes the bucket settings teams used to enter here (storage keys included), now that
 * files go through the toolkit. Run once per deployment:
 * `npx convex run storage:forgetOldStorageSettings`. The table is no longer in the schema,
 * so it is reached by name.
 */
export const forgetOldStorageSettings = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const db = ctx.db as unknown as {
      query: (table: string) => { take: (n: number) => Promise<{ _id: string }[]> };
      delete: (id: string) => Promise<void>;
    };
    const rows = await db.query("storageConnections").take(500);
    for (const row of rows) await db.delete(row._id);
    return rows.length;
  },
});

/** A free key for a new upload in `folder` (lib/uploadKeys.ts). */
/**
 * Whether the team already has an upload of exactly this size (brand files aside): the
 * same recording found in a second place, such as Dropbox on this computer and in the
 * cloud, is brought in once.
 */
export const hasSameSize = internalQuery({
  args: { organizationId: v.string(), size: v.number() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    if (args.size <= 0) return false;
    const same = await ctx.db
      .query("uploads")
      .withIndex("by_organization_and_size", (q) =>
        q.eq("organizationId", args.organizationId).eq("size", args.size),
      )
      .take(10);
    return same.some((one) => one.purpose !== "brand" && one.status === "ready");
  },
});

export const freeKey = internalQuery({
  args: { organizationId: v.string(), folder: v.string(), fileName: v.string() },
  returns: v.string(),
  handler: async (ctx, args) =>
    await freeUploadKey(ctx, args.organizationId, args.folder, args.fileName),
});
