import { teamFolder } from "@takewon/automation-core";
import { sameFileIn } from "../importJobs";
import { freeUploadKey } from "../uploadKeys";
import { v, type ObjectType } from "convex/values";
import { internal } from "../../_generated/api";
import { enqueueJob } from "../queue";
import { recordingFileName } from "../zoom";
import { FALLBACK_TOPIC } from "./app";
import { downloadUrl } from "./tokens";
import type { MutationCtx } from "../../_generated/server";

export const recordingValidator = v.object({
  recordingName: v.optional(v.string()),
  driveFileId: v.string(),
  topic: v.string(),
  startTime: v.number(),
  minutes: v.union(v.number(), v.null()),
  size: v.number(),
  contentType: v.string(),
  sharedBy: v.optional(v.union(v.string(), v.null())),
});

export type StartOutcome = "started" | "already" | "duplicate" | "no_toolkit" | "gone";

export const startImportArgs = {
  connectionId: v.id("googleMeetConnections"),
  recording: recordingValidator,
};

export async function startGoogleMeetImport(
  ctx: MutationCtx,
  args: ObjectType<typeof startImportArgs>,
): Promise<StartOutcome> {
  const connection = await ctx.db.get(args.connectionId);
  if (!connection) return "gone";
  const { organizationId } = connection;
  const { recording } = args;
  const before = await ctx.db
    .query("googleMeetImports")
    .withIndex("by_file", (q) =>
      q.eq("organizationId", organizationId).eq("driveFileId", recording.driveFileId),
    )
    .first();
  if (before && (before.status === "importing" || before.status === "done")) return "already";
  const twin = await sameFileIn(ctx, organizationId, recording.size);
  if (twin) {
    const fields = {
      status: "duplicate" as const,
      uploadId: twin._id,
      connectionId: connection._id,
      error: undefined,
    };
    if (before) await ctx.db.patch(before._id, fields);
    else {
      await ctx.db.insert("googleMeetImports", {
        organizationId,
        recordingName: recording.recordingName,
        driveFileId: recording.driveFileId,
        topic: recording.topic,
        startTime: recording.startTime,
        ...fields,
      });
    }
    return "duplicate";
  }

  const fileName = recordingFileName(recording.topic, recording.startTime, "mp4", FALLBACK_TOPIC);
  const key = await freeUploadKey(ctx, organizationId, "Uploads/Google Meet/", fileName);
  const importId =
    before?._id ??
    (await ctx.db.insert("googleMeetImports", {
      organizationId,
      connectionId: connection._id,
      recordingName: recording.recordingName,
      driveFileId: recording.driveFileId,
      topic: recording.topic,
      startTime: recording.startTime,
      status: "importing",
    }));
  const queued = await enqueueJob(ctx, {
    organizationId,
    stepId: "storage-upload-s3",
    input: {
      file_url: downloadUrl(recording.driveFileId),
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
    source: "google_meet",
    ...(recording.sharedBy ? { sharedBy: recording.sharedBy } : {}),
  });
  await ctx.db.patch(queued.jobId, { googleMeetImportId: importId });
  await ctx.db.patch(importId, {
    connectionId: connection._id,
    status: "importing",
    uploadId,
    jobId: queued.jobId,
    error: undefined,
  });
  // Sent on separately, so bringing in several recordings never clashes with jobs other
  // work on the team is starting or finishing at the same moment.
  await ctx.scheduler.runAfter(0, internal.automations.jobs.pumpTeam, { organizationId });
  return "started";
}
