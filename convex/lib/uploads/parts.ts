import { MAX_FILE_BYTES, MAX_FILE_TEXT, MAX_PARTS, planParts } from "@takewon/automation-core";
import { ConvexError } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import { type ActionCtx, type MutationCtx } from "../../_generated/server";
import { abortParts, bucketOf, completeParts, keyExists, signParts } from "../bucket";
import { addUploadToLibrary } from "../library";
import { UPLOAD_LINK_SECONDS, MAX_PARTS_PER_SIGN, NO_STORAGE } from "./send";

/** The bucket and parts upload behind an upload still being sent in parts. */
export async function partsOfUpload(ctx: ActionCtx, upload: Doc<"uploads">) {
  if (upload.status !== "uploading" || !upload.partsUploadId) {
    throw new ConvexError({
      code: "not_uploading",
      message: "This file is not being sent in parts.",
    });
  }
  const storage = await ctx.runQuery(internal.library.storage.load, {
    organizationId: upload.organizationId,
  });
  if (!storage) throw new ConvexError({ code: "no_storage", message: NO_STORAGE });
  return { upload, partsUploadId: upload.partsUploadId, bucket: await bucketOf(storage) };
}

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
  await ctx.runMutation(internal.library.storage.partsJoined, { uploadId: upload._id });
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
  await ctx.runMutation(internal.library.storage.partsCopied, {
    uploadId: upload._id,
    size: total,
  });
}

const COPY_PART_BYTES = 8 * 1024 * 1024;

/** Drops an upload still being sent, for a caller already checked. */
export async function cancelUploadOf(ctx: ActionCtx, upload: Doc<"uploads">): Promise<void> {
  if (upload.status !== "uploading") return;
  if (upload.partsUploadId) {
    const storage = await ctx.runQuery(internal.library.storage.load, {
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
  await ctx.runMutation(internal.library.storage.dropUnfinished, { uploadId: upload._id });
}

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
  await ctx.scheduler.runAfter(0, internal.library.storage.readDetails, { uploadId: upload._id });
}
