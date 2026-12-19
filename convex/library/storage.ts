import { readFileDetails, uploadKind, type PartsPlan } from "@takewon/automation-core";
import { callStep, getStep } from "@takewon/step-catalog";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "../_generated/server";
import { MANAGER_ROLES, requireMember } from "../lib/teamAuthz";
import { editStyleChoiceValidator, editStyleEntryOf } from "../lib/editStyles";
import {
  BucketError,
  bucketForFile,
  bucketOf,
  presign,
  storageConnection,
  type StoredOn,
} from "../lib/bucket";
import { deleteLibraryItem } from "../lib/library";
import { freeUploadKey } from "../lib/uploadKeys";
import { reuseKnownWork } from "./sameFiles";
import { fileDetailsValidator } from "../tables/validators";
import { previewLinksArgs, previewLinksFor } from "../lib/uploads/links";
import { signPartsOf, joinPartsOf, cancelUploadOf, finishReady } from "../lib/uploads/parts";
import {
  READ_LINK_SECONDS,
  NO_STORAGE,
  fromComputerValidator,
  sendPlanValidator,
} from "../lib/uploads/send";
import { startUploadAs } from "../lib/uploads/start";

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
    const { userId } = await ctx.runQuery(internal.library.storage.authorize, {
      organizationId: args.organizationId,
      managersOnly: false,
    });
    return await startUploadAs(ctx, { ...args, userId });
  },
});

/** PUT links for the next parts of a file being sent in parts. */
export const signUploadParts = action({
  args: { uploadId: v.id("uploads"), partNumbers: v.array(v.number()) },
  returns: v.array(v.object({ partNumber: v.number(), url: v.string() })),
  handler: async (ctx, args): Promise<{ partNumber: number; url: string }[]> => {
    const upload = await ctx.runQuery(internal.library.storage.loadUpload, {
      uploadId: args.uploadId,
    });
    return await signPartsOf(ctx, upload, args.partNumbers);
  },
});

/** Joins the parts the browser sent into the file. Then `finishUpload` marks it ready. */
export const completeUploadParts = action({
  args: {
    uploadId: v.id("uploads"),
    parts: v.array(v.object({ partNumber: v.number(), etag: v.string() })),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const upload = await ctx.runQuery(internal.library.storage.loadUpload, {
      uploadId: args.uploadId,
    });
    await joinPartsOf(ctx, upload, args.parts);
    return null;
  },
});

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
    const upload = await ctx.runQuery(internal.library.storage.loadUpload, {
      uploadId: args.uploadId,
    });
    await cancelUploadOf(ctx, upload);
    return null;
  },
});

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
    const upload = await ctx.runQuery(internal.library.storage.loadUpload, {
      uploadId: args.uploadId,
    });
    const storage = await ctx.runQuery(internal.library.storage.load, {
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
  args: previewLinksArgs,
  returns: v.array(v.object({ uploadId: v.id("uploads"), url: v.string() })),
  handler: (ctx, args): Promise<{ uploadId: Doc<"uploads">["_id"]; url: string }[]> =>
    previewLinksFor(ctx, args),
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
    const found = await ctx.runQuery(internal.library.storage.loadForDetails, args);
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
        if (details)
          await ctx.runMutation(internal.library.storage.saveDetails, { ...args, details });
      }
    } catch {
      // Details are a help, not a need: the upload is fine without them.
    }
    // The very same file brought in before: its words are copied, not heard again, before
    // any automation starts on it.
    await reuseKnownWork(ctx, upload._id);
    // A video brought in from a link to copy its look is studied now.
    if (upload.source === "link") {
      await ctx.runMutation(internal.library.links.detailsRead, { uploadId: upload._id });
    }
    // A logo or music track is kept for steps to use, a page recording is material for an
    // edit, and a chat file is for the agent: none starts an automation.
    if (!upload.purpose) {
      await ctx.runAction(internal.automations.automations.uploadFinished, args);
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
 * `npx convex run library/storage:forgetOldStorageSettings`. The table is no longer in the schema,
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
