import { transcriptPieceFields } from "../tables/validators";
import { captionFileFormat } from "@takewon/automation-core";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation, internalQuery } from "../_generated/server";
import { requireMember } from "../lib/teamAuthz";
import { storageConnection } from "../lib/bucket";
import { deletePieces } from "../lib/library";
import { enqueueJob } from "../lib/queue";
import { refreshBrollLike } from "../lib/broll";

/** A transcript that could not be started says why, so the file can be tried again. */
export const transcriptNotStarted = internalMutation({
  args: { itemId: v.id("libraryItems"), error: v.string() },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.itemId);
    if (!item || item.transcript?.jobId) return;
    await ctx.db.patch(item._id, {
      transcript: { status: "failed", error: args.error, at: Date.now() },
    });
  },
});

export const loadInternal = internalQuery({
  args: { itemId: v.id("libraryItems") },
  handler: async (ctx, args) => await ctx.db.get(args.itemId),
});

/** Queues the transcription of one file. False when there is nothing to do. */
export const startTranscript = internalMutation({
  args: { itemId: v.id("libraryItems"), mediaUrl: v.string(), asMember: v.boolean() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.itemId);
    if (!item) return false;
    const createdBy = args.asMember
      ? (await requireMember(ctx, item.organizationId)).userId
      : (item.createdBy ?? "library");
    // A job already on its way; a catch-up marks files "working" before their job exists.
    if (item.transcript?.status === "working" && item.transcript.jobId) return false;
    if (captionFileFormat(item.key ?? item.url ?? "")) {
      await ctx.db.patch(item._id, { transcript: { status: "working", at: Date.now() } });
      await ctx.scheduler.runAfter(0, internal.library.library.readCaptions, { itemId: item._id });
      return true;
    }
    if (item.kind !== "video" && item.kind !== "audio") return false;
    const queued = await enqueueJob(ctx, {
      organizationId: item.organizationId,
      stepId: "media-transcribe",
      input: {
        media_url: args.mediaUrl,
        include_text: false,
        include_segments: true,
        // Each word's timing, for subtitles and for the steps that cut by words.
        word_timestamps: true,
        // Kept as a file at the toolkit: a long video's segments would not fit in a result.
        response_type: "cloud",
      },
      createdBy,
    });
    if (!queued.ok) {
      await ctx.db.patch(item._id, {
        transcript: { status: "failed", error: queued.message, at: Date.now() },
      });
      return false;
    }
    await ctx.db.patch(queued.jobId, { libraryItemId: item._id });
    await ctx.db.patch(item._id, {
      transcript: { status: "working", jobId: queued.jobId, at: Date.now() },
    });
    // Sent on separately, so starting a transcript never clashes with a job finishing.
    await ctx.scheduler.runAfter(0, internal.automations.jobs.pumpTeam, {
      organizationId: item.organizationId,
    });
    return true;
  },
});

/** A finished transcription job and where to read its segments. */
export const transcriptJob = internalQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job?.libraryItemId) return null;
    const connection = await storageConnection(ctx, job.organizationId);
    const item = await ctx.db.get(job.libraryItemId);
    return { job, connection, duration: item?.details?.duration ?? null };
  },
});

export const saveTranscript = internalMutation({
  args: {
    itemId: v.id("libraryItems"),
    jobId: v.id("jobs"),
    ok: v.boolean(),
    error: v.optional(v.string()),
    pieces: v.optional(v.array(v.object(transcriptPieceFields))),
  },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.itemId);
    // A newer try has started since; its answer is the one that counts.
    if (!item || item.transcript?.jobId !== args.jobId) return;
    if (!args.ok) {
      await ctx.db.patch(item._id, {
        transcript: { status: "failed", jobId: args.jobId, error: args.error, at: Date.now() },
      });
      return;
    }
    await deletePieces(ctx, item._id);
    for (const piece of args.pieces ?? []) {
      await ctx.db.insert("transcriptPieces", {
        organizationId: item.organizationId,
        itemId: item._id,
        ...piece,
      });
    }
    await ctx.db.patch(item._id, {
      transcript: { status: "ready", jobId: args.jobId, at: Date.now() },
    });
    // How much is said in it helps tell B-Roll from a talking head.
    await refreshBrollLike(ctx, item._id);
    // Every upload gets a storyboard drafted from what was said in it.
    if (item.source === "upload" && (item.kind === "video" || item.kind === "audio")) {
      await ctx.scheduler.runAfter(0, internal.storyboards.storyboards.draftForUpload, {
        itemId: item._id,
      });
    }
  },
});

export const saveCaptionLines = internalMutation({
  args: {
    itemId: v.id("libraryItems"),
    lines: v.optional(v.array(v.object({ start: v.number(), end: v.number(), text: v.string() }))),
  },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.itemId);
    if (!item) return;
    if (!args.lines) {
      await ctx.db.patch(item._id, {
        transcript: {
          status: "failed",
          error: "The caption file could not be read.",
          at: Date.now(),
        },
      });
      return;
    }
    await deletePieces(ctx, item._id);
    for (const line of args.lines) {
      await ctx.db.insert("transcriptPieces", {
        organizationId: item.organizationId,
        itemId: item._id,
        ...line,
      });
    }
    await ctx.db.patch(item._id, { transcript: { status: "ready", at: Date.now() } });
  },
});
