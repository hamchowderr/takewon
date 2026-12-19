import { sourceKey } from "@takewon/automation-core";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
  type ActionCtx,
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "../_generated/server";
import { bucketForFile, presign, storageConnection } from "../lib/bucket";
import { refreshBrollLike } from "../lib/broll";
import { fingerprintOf, sizeOf } from "../lib/fingerprint";
import { deletePieces } from "../lib/library";

/**
 * A file the team already has is not worked on again. When an upload is the very same file
 * as an earlier one (same size and fingerprint, lib/fingerprint.ts), the words heard in it
 * and its Library transcript are copied from the earlier upload instead of transcribing it
 * again. A Best Moments or Chapters pick on it then reads those words, and asks the model
 * nothing new when its settings match an earlier pick (pickAnswers).
 */

// Earlier uploads of the same size looked at, newest first.
const MOST_CANDIDATES = 5;
const LINK_SECONDS = 60 * 60;

export const load = internalQuery({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (!upload || upload.status !== "ready") return null;
    const connection = await storageConnection(ctx, upload.organizationId);
    if (!connection) return null;
    // Its size is read from the bucket first (a file from a link comes in without one).
    if (upload.size <= 0) return { upload, connection, candidates: [] };
    const sameSize = await ctx.db
      .query("uploads")
      .withIndex("by_organization_and_size", (q) =>
        q.eq("organizationId", upload.organizationId).eq("size", upload.size),
      )
      .order("desc")
      .take(MOST_CANDIDATES + 1);
    const candidates = sameSize.filter(
      (other) =>
        other._id !== upload._id &&
        other.status === "ready" &&
        other._creationTime < upload._creationTime,
    );
    return { upload, connection, candidates: candidates.slice(0, MOST_CANDIDATES) };
  },
});

export const saveFingerprint = internalMutation({
  args: { uploadId: v.id("uploads"), fingerprint: v.string() },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (upload && !upload.fingerprint) {
      await ctx.db.patch(upload._id, { fingerprint: args.fingerprint });
    }
  },
});

/**
 * Marks `uploadId` as the same file as `sameAs` and copies what is known about it: the
 * words heard (spokenWords, by the file's address) and the Library transcript. True when
 * the upload's Library copy now has its transcript. The picture model's look and where its
 * slides are (screenMaps) are copied too.
 */
export const saveSize = internalMutation({
  args: { uploadId: v.id("uploads"), size: v.number() },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (upload && upload.size <= 0) await ctx.db.patch(upload._id, { size: args.size });
  },
});

export const copyKnown = internalMutation({
  args: {
    uploadId: v.id("uploads"),
    sameAs: v.id("uploads"),
    from: v.string(),
    to: v.string(),
  },
  handler: async (ctx, args): Promise<boolean> => {
    const upload = await ctx.db.get(args.uploadId);
    const original = await ctx.db.get(args.sameAs);
    if (!upload || !original || upload.organizationId !== original.organizationId) return false;
    const organizationId = upload.organizationId;
    if (upload.sameAs !== original._id) await ctx.db.patch(upload._id, { sameAs: original._id });

    const heardHere = await ctx.db
      .query("spokenWords")
      .withIndex("by_source", (q) => q.eq("organizationId", organizationId).eq("source", args.to))
      .first();
    if (!heardHere && args.from !== args.to) {
      const rows = await ctx.db
        .query("spokenWords")
        .withIndex("by_source", (q) =>
          q.eq("organizationId", organizationId).eq("source", args.from),
        )
        .collect();
      for (const row of rows) {
        await ctx.db.insert("spokenWords", { ...fieldsOf(row), source: args.to });
      }
    }

    await copyScreenMap(ctx, organizationId, args.from, args.to);

    const item = await libraryItemOf(ctx, upload._id);
    if (!item) return false;
    const earlier = await libraryItemOf(ctx, original._id);
    if (earlier) await copyLook(ctx, earlier, item);
    if (item.transcript?.status === "ready") return true;
    if (earlier?.transcript?.status !== "ready") return false;
    await deletePieces(ctx, item._id);
    const pieces = ctx.db
      .query("transcriptPieces")
      .withIndex("by_item_and_start", (q) => q.eq("itemId", earlier._id));
    for await (const piece of pieces) {
      await ctx.db.insert("transcriptPieces", { ...fieldsOf(piece), itemId: item._id });
    }
    await ctx.db.patch(item._id, {
      transcript: {
        status: "ready",
        ...(earlier.transcript.language ? { language: earlier.transcript.language } : {}),
        at: Date.now(),
      },
    });
    await refreshBrollLike(ctx, item._id);
    return true;
  },
});

/**
 * The picture model's look at the earlier copy (its frames and whether it looks like
 * B-Roll), so the same file is not looked at again. Left alone when this copy has a look
 * of its own or one on its way.
 */
/** Copies where a file's slides are (screenMaps) to its copy, unless the copy has them. */
async function copyScreenMap(ctx: MutationCtx, organizationId: string, from: string, to: string) {
  if (from === to) return;
  const mapOf = (source: string) =>
    ctx.db
      .query("screenMaps")
      .withIndex("by_source", (q) => q.eq("organizationId", organizationId).eq("source", source))
      .first();
  if (await mapOf(to)) return;
  const shown = await mapOf(from);
  if (shown) await ctx.db.insert("screenMaps", { ...fieldsOf(shown), source: to });
}

async function copyLook(ctx: MutationCtx, earlier: Doc<"libraryItems">, item: Doc<"libraryItems">) {
  if (item.look || earlier.look?.status !== "ready") return;
  const frames = ctx.db
    .query("libraryFrames")
    .withIndex("by_item", (q) => q.eq("itemId", earlier._id));
  for await (const frame of frames) {
    await ctx.db.insert("libraryFrames", { ...fieldsOf(frame), itemId: item._id });
  }
  await ctx.db.patch(item._id, {
    look: {
      status: "ready",
      ...(earlier.look.brollLike !== undefined ? { brollLike: earlier.look.brollLike } : {}),
      at: Date.now(),
    },
  });
}

/** A row's own fields, without the ids Convex gives it, to insert as a new row. */
function fieldsOf<T extends { _id: unknown; _creationTime: number }>(
  row: T,
): Omit<T, "_id" | "_creationTime"> {
  const copy: Partial<T> = { ...row };
  delete copy._id;
  delete copy._creationTime;
  return copy as Omit<T, "_id" | "_creationTime">;
}

async function libraryItemOf(ctx: Pick<QueryCtx, "db">, uploadId: Doc<"uploads">["_id"]) {
  return await ctx.db
    .query("libraryItems")
    .withIndex("by_upload", (q) => q.eq("uploadId", uploadId))
    .first();
}

/**
 * Finds an earlier upload of the very same file and copies what is known about it. True
 * when the upload's Library transcript is there now, so it needs no transcribing. Anything
 * that goes wrong (the bucket out of reach) leaves the upload to be worked on as usual.
 */
export async function reuseKnownWork(
  ctx: ActionCtx,
  uploadId: Doc<"uploads">["_id"],
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  try {
    let found = await ctx.runQuery(internal.library.sameFiles.load, { uploadId });
    if (!found) return false;
    const linkTo = async (file: Doc<"uploads">) =>
      await presign(await bucketForFile(found!.connection, file), "GET", file.key, LINK_SECONDS);
    if (found.upload.size <= 0) {
      const size = await sizeOf(await linkTo(found.upload), fetcher);
      await ctx.runMutation(internal.library.sameFiles.saveSize, { uploadId, size });
      found = await ctx.runQuery(internal.library.sameFiles.load, { uploadId });
      if (!found) return false;
    }
    const { upload, candidates } = found;
    if (candidates.length === 0) return false;
    const fingerprintFor = async (file: Doc<"uploads">) => {
      if (file.fingerprint) return file.fingerprint;
      const fingerprint = await fingerprintOf(await linkTo(file), file.size, fetcher);
      await ctx.runMutation(internal.library.sameFiles.saveFingerprint, {
        uploadId: file._id,
        fingerprint,
      });
      return fingerprint;
    };
    const mine = await fingerprintFor(upload);
    for (const candidate of candidates) {
      if ((await fingerprintFor(candidate)) !== mine) continue;
      return await ctx.runMutation(internal.library.sameFiles.copyKnown, {
        uploadId: upload._id,
        sameAs: candidate._id,
        from: sourceKey(await linkTo(candidate)),
        to: sourceKey(await linkTo(upload)),
      });
    }
    return false;
  } catch {
    return false;
  }
}
