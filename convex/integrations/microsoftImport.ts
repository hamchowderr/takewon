import { teamFolder } from "@takewon/automation-core";
import { freeUploadKey } from "../lib/uploadKeys";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation, internalQuery } from "../_generated/server";
import {} from "../lib/microsoft";
import { enqueueJob } from "../lib/queue";
import { recordingFileName } from "../lib/zoom";
import { type StartOutcome, contentUrl, recordingValidator } from "../lib/microsoftGraph";
import { sameFileIn } from "../lib/importJobs";

/**
 * Starts bringing one recording in: records an upload that is on its way, and has the
 * toolkit stream the file from OneDrive into the team's folder. A recording already
 * brought in, or on its way, is left alone; one that failed is tried again. A shared
 * recording whose file is already in Uploads is marked as in, and not brought in twice.
 */
export const startImport = internalMutation({
  args: { connectionId: v.id("microsoftConnections"), recording: recordingValidator },
  handler: async (ctx, args): Promise<StartOutcome> => {
    const connection = await ctx.db.get(args.connectionId);
    if (!connection) return "gone";
    const { organizationId } = connection;
    const { recording } = args;
    const before = (
      await ctx.db
        .query("microsoftImports")
        .withIndex("by_item", (q) =>
          q.eq("organizationId", organizationId).eq("itemId", recording.itemId),
        )
        .take(10)
    ).find((one) => (one.driveId ?? "") === (recording.driveId ?? ""));
    if (before && before.status !== "failed") return "already";
    if (recording.driveId) {
      const same = await sameFileIn(ctx, organizationId, recording.size);
      if (same) {
        const fields = {
          organizationId,
          connectionId: connection._id,
          itemId: recording.itemId,
          driveId: recording.driveId,
          topic: recording.topic,
          startTime: recording.startTime,
          status: "done" as const,
          uploadId: same._id,
          error: undefined,
        };
        if (before) await ctx.db.patch(before._id, fields);
        else await ctx.db.insert("microsoftImports", fields);
        return "duplicate";
      }
    }

    const fileName = recordingFileName(recording.topic, recording.startTime, recording.extension);
    const key = await freeUploadKey(ctx, organizationId, "Uploads/Microsoft Teams/", fileName);
    const importId =
      before?._id ??
      (await ctx.db.insert("microsoftImports", {
        organizationId,
        connectionId: connection._id,
        itemId: recording.itemId,
        ...(recording.driveId ? { driveId: recording.driveId } : {}),
        topic: recording.topic,
        startTime: recording.startTime,
        status: "importing",
      }));
    const queued = await enqueueJob(ctx, {
      organizationId,
      stepId: "storage-upload-s3",
      input: {
        file_url: contentUrl(recording.itemId, recording.driveId),
        // The toolkit names files by their key in the bucket: the team's own folder.
        filename: `${teamFolder(organizationId)}${key}`,
      },
      createdBy: connection.userId,
    });
    if (!queued.ok) {
      await ctx.db.patch(importId, {
        status: "failed",
        connectionId: connection._id,
        error:
          queued.code === "no_toolkit"
            ? "Connect your toolkit first, so there is somewhere for recordings to go."
            : queued.message,
      });
      return "no_toolkit";
    }
    const uploadId = await ctx.db.insert("uploads", {
      organizationId,
      key,
      fileName,
      contentType: recording.contentType,
      size: recording.size,
      status: "uploading",
      createdBy: connection.userId,
      source: "microsoft",
    });
    await ctx.db.patch(queued.jobId, { microsoftImportId: importId });
    await ctx.db.patch(importId, {
      connectionId: connection._id,
      status: "importing",
      uploadId,
      jobId: queued.jobId,
      error: undefined,
    });
    // Sent on separately, so bringing in several files never clashes with jobs other
    // work on the team is starting or finishing at the same moment.
    await ctx.scheduler.runAfter(0, internal.automations.jobs.pumpTeam, { organizationId });
    return "started";
  },
});

export const importForJob = internalQuery({
  args: { microsoftImportId: v.id("microsoftImports") },
  handler: async (ctx, args) => await ctx.db.get(args.microsoftImportId),
});
