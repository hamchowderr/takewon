import {
  PREVIEW_SECONDS,
  previewCutRequest,
  previewFrom,
  previewPlan,
} from "@takewon/style-library";
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from "../_generated/server";
import { requireMember } from "../lib/teamAuthz";
import { enqueueJob, pump } from "../lib/queue";
import { teamEntry } from "./styleLibrary";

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

async function latestOf(ctx: QueryCtx, organizationId: string, id: string) {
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
}

/** The latest preview of an effect in the team, as the effect's page shows it. */
export const latest = query({
  args: { organizationId: v.string(), id: v.string() },
  handler: async (ctx, { organizationId, id }) => {
    await requireMember(ctx, organizationId);
    return latestOf(ctx, organizationId, id);
  },
});

/** The same, for the agent and AI apps, which already know the caller is on the team. */
export const latestAs = internalQuery({
  args: { organizationId: v.string(), id: v.string() },
  handler: (ctx, { organizationId, id }) => latestOf(ctx, organizationId, id),
});

const makeArgs = { id: v.string(), uploadId: v.optional(v.id("uploads")) };

async function start(
  ctx: MutationCtx,
  organizationId: string,
  userId: string,
  id: string,
  uploadId?: Id<"uploads">,
): Promise<Id<"stylePreviews">> {
  const entry = await teamEntry(ctx, organizationId, userId, id);
  if (!entry) fail("not_found", "This effect isn't in your team's library.");
  const plan = previewPlan(entry, "upload:check");
  if (!plan.ok) fail("invalid_input", plan.reason);

  const upload = uploadId ? await ctx.db.get(uploadId) : await newestVideo(ctx, organizationId);
  if (!usable(upload, organizationId)) {
    fail(
      "invalid_input",
      uploadId
        ? "Pick a video from your uploads that has finished coming in."
        : "Upload a video first. Previews are drawn on your own footage.",
    );
  }

  const working = await ctx.db
    .query("stylePreviews")
    .withIndex("by_organization_and_entry", (q) =>
      q.eq("organizationId", organizationId).eq("entryId", entry.id),
    )
    .order("desc")
    .first();
  if (working?.status === "working") return working._id;

  const cut = await enqueueJob(ctx, {
    organizationId,
    stepId: "ffmpeg-compose",
    input: previewCutRequest(`upload:${upload._id}`, previewFrom(upload.details?.duration ?? 0)),
    createdBy: userId,
  });
  if (!cut.ok) fail(cut.code, cut.message);
  const previewId = await ctx.db.insert("stylePreviews", {
    organizationId,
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
  await pump(ctx, organizationId);
  return previewId;
}

/**
 * Starts a preview of an effect on one of the team's videos: the one given, else the newest.
 * Returns the preview's id. Refuses an effect that cannot be previewed yet, and saying why.
 */
export const make = mutation({
  args: { organizationId: v.string(), ...makeArgs },
  handler: async (ctx, { organizationId, id, uploadId }): Promise<Id<"stylePreviews">> => {
    const { userId } = await requireMember(ctx, organizationId);
    return start(ctx, organizationId, userId, id, uploadId);
  },
});

/** The same, for the agent and AI apps, as the person. */
export const makeAs = internalMutation({
  args: { organizationId: v.string(), userId: v.string(), ...makeArgs },
  handler: (ctx, { organizationId, userId, id, uploadId }): Promise<Id<"stylePreviews">> =>
    start(ctx, organizationId, userId, id, uploadId),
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
    const entry = await teamEntry(ctx, preview.organizationId, preview.createdBy, preview.entryId);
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
