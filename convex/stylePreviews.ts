import {
  builtinEntry,
  parseId,
  PREVIEW_SECONDS,
  previewCutRequest,
  previewFrom,
  previewPlan,
  type StyleEntry,
} from "@takewon/style-library";
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { type MutationCtx, mutation, type QueryCtx, query } from "./_generated/server";
import { requireMember } from "./lib/authz";
import { enqueueJob, pump } from "./lib/queue";
import { teamEntries } from "./styleLibrary";

/**
 * # Previews of effects
 *
 * A person asks to see an effect on one of the team's own videos. The toolkit first cuts
 * PREVIEW_SECONDS out of the video (the cut job), then draws the effect on that short copy
 * (the draw job, the motion step). The latest preview of each effect is kept per team, so
 * anyone on the team sees it when they open the effect.
 */

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

/** How many recent uploads are looked through for a video to preview on. */
const RECENT_UPLOADS = 50;

async function entryOf(
  ctx: QueryCtx,
  organizationId: string,
  userId: string,
  id: string,
): Promise<StyleEntry | null> {
  const parsed = parseId(id);
  if (!parsed) return null;
  if (parsed.source === "builtin") return builtinEntry(id);
  const entries = await teamEntries(ctx, organizationId, userId);
  return entries.find((entry) => entry.id === id) ?? null;
}

function usable(upload: Doc<"uploads"> | null, organizationId: string): upload is Doc<"uploads"> {
  return (
    !!upload &&
    upload.organizationId === organizationId &&
    upload.status === "ready" &&
    upload.contentType.startsWith("video/") &&
    upload.details?.hasVideo !== false &&
    !!upload.details?.duration
  );
}

/** The team's newest video that the toolkit has read, or null. */
async function newestVideo(ctx: QueryCtx, organizationId: string) {
  const recent = await ctx.db
    .query("uploads")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .order("desc")
    .take(RECENT_UPLOADS);
  return recent.find((upload) => usable(upload, organizationId)) ?? null;
}

/** The latest preview of an effect in the team, as the effect's page shows it. */
export const latest = query({
  args: { organizationId: v.string(), id: v.string() },
  handler: async (ctx, { organizationId, id }) => {
    await requireMember(ctx, organizationId);
    const preview = await ctx.db
      .query("stylePreviews")
      .withIndex("by_organization_and_entry", (q) =>
        q.eq("organizationId", organizationId).eq("entryId", id),
      )
      .order("desc")
      .first();
    if (!preview) return null;
    return {
      status: preview.status,
      videoUrl: preview.videoUrl ?? null,
      error: preview.error ?? null,
      sourceName: preview.sourceName,
      version: preview.version,
      at: preview.at,
    };
  },
});

/**
 * Starts a preview of an effect on one of the team's videos: the one given, else the newest.
 * Returns the preview's id. Refuses an effect that cannot be previewed yet, and saying why.
 */
export const make = mutation({
  args: { organizationId: v.string(), id: v.string(), uploadId: v.optional(v.id("uploads")) },
  handler: async (ctx, args): Promise<Id<"stylePreviews">> => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const entry = await entryOf(ctx, args.organizationId, userId, args.id);
    if (!entry) fail("not_found", "This effect isn't in your team's library.");
    const plan = previewPlan(entry, "upload:check");
    if (!plan.ok) fail("invalid_input", plan.reason);

    const upload = args.uploadId
      ? await ctx.db.get(args.uploadId)
      : await newestVideo(ctx, args.organizationId);
    if (!usable(upload, args.organizationId)) {
      fail(
        "invalid_input",
        args.uploadId
          ? "Pick a video from your uploads that has finished coming in."
          : "Upload a video first. Previews are drawn on your own footage.",
      );
    }

    const working = await ctx.db
      .query("stylePreviews")
      .withIndex("by_organization_and_entry", (q) =>
        q.eq("organizationId", args.organizationId).eq("entryId", entry.id),
      )
      .order("desc")
      .first();
    if (working?.status === "working") return working._id;

    const cut = await enqueueJob(ctx, {
      organizationId: args.organizationId,
      stepId: "ffmpeg-compose",
      input: previewCutRequest(`upload:${upload._id}`, previewFrom(upload.details?.duration ?? 0)),
      createdBy: userId,
    });
    if (!cut.ok) fail(cut.code, cut.message);
    const previewId = await ctx.db.insert("stylePreviews", {
      organizationId: args.organizationId,
      entryId: entry.id,
      version: entry.version,
      uploadId: upload._id,
      sourceName: upload.fileName,
      status: "working",
      cutJobId: cut.jobId,
      createdBy: userId,
      at: Date.now(),
    });
    await ctx.db.patch(cut.jobId, { stylePreviewId: previewId });
    await pump(ctx, args.organizationId);
    return previewId;
  },
});

/** Called whenever a job finishes: the cut sends the draw, and the draw ends the preview. */
export async function onStylePreviewJob(ctx: MutationCtx, job: Doc<"jobs">): Promise<void> {
  if (!job.stylePreviewId) return;
  const preview = await ctx.db.get(job.stylePreviewId);
  if (!preview || preview.status !== "working") return;
  if (job.status !== "done" && job.status !== "failed") return;
  const output = job.status === "done" ? job.outputs[0] : undefined;

  if (job._id === preview.cutJobId) {
    if (!output) {
      await ctx.db.patch(preview._id, {
        status: "failed",
        error: `The toolkit could not cut ${PREVIEW_SECONDS} seconds out of the video: ${job.error ?? "it gave no file back"}.`,
      });
      return;
    }
    const entry = await entryOf(ctx, preview.organizationId, preview.createdBy, preview.entryId);
    const plan = entry ? previewPlan(entry, output) : null;
    if (!plan?.ok) {
      await ctx.db.patch(preview._id, {
        status: "failed",
        error: plan?.reason ?? "This effect is no longer in the team's library.",
      });
      return;
    }
    const draw = await enqueueJob(ctx, {
      organizationId: preview.organizationId,
      stepId: "video-motion",
      input: plan.input,
      createdBy: preview.createdBy,
    });
    if (!draw.ok) {
      await ctx.db.patch(preview._id, { status: "failed", error: draw.message });
      return;
    }
    await ctx.db.patch(draw.jobId, { stylePreviewId: preview._id });
    await ctx.db.patch(preview._id, { drawJobId: draw.jobId });
    await pump(ctx, preview.organizationId);
    return;
  }

  if (job._id === preview.drawJobId) {
    await ctx.db.patch(
      preview._id,
      output
        ? { status: "ready", videoUrl: output }
        : {
            status: "failed",
            error: `The toolkit could not draw the effect: ${job.error ?? "it gave no video back"}.`,
          },
    );
  }
}
