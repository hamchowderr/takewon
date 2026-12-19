import { teamFolder } from "@takewon/automation-core";
import { freeUploadKey } from "../uploadKeys";
import { v, type ObjectType } from "convex/values";
import { internal } from "../../_generated/api";
import { enqueueJob } from "../queue";
import { recordingFileName } from "../zoom";
import type { MutationCtx } from "../../_generated/server";

const meetingValidator = v.object({
  uuid: v.string(),
  topic: v.string(),
  startTime: v.number(),
  file: v.object({
    id: v.string(),
    downloadUrl: v.string(),
    extension: v.union(v.literal("mp4"), v.literal("m4a")),
    contentType: v.string(),
    size: v.number(),
  }),
});

export type StartOutcome = "started" | "already" | "no_toolkit" | "gone";

export const startImportArgs = {
  connectionId: v.id("zoomConnections"),
  meeting: meetingValidator,
  downloadTokenCipher: v.optional(v.string()),
};

export async function startZoomImport(
  ctx: MutationCtx,
  args: ObjectType<typeof startImportArgs>,
): Promise<StartOutcome> {
  const connection = await ctx.db.get(args.connectionId);
  if (!connection) return "gone";
  const { organizationId } = connection;
  const before = await ctx.db
    .query("zoomImports")
    .withIndex("by_file", (q) =>
      q.eq("organizationId", organizationId).eq("recordingFileId", args.meeting.file.id),
    )
    .first();
  if (before && before.status !== "failed") return "already";

  const fileName = recordingFileName(
    args.meeting.topic,
    args.meeting.startTime,
    args.meeting.file.extension,
  );
  const key = await freeUploadKey(ctx, organizationId, "Uploads/Zoom/", fileName);
  const importId =
    before?._id ??
    (await ctx.db.insert("zoomImports", {
      organizationId,
      connectionId: connection._id,
      meetingUuid: args.meeting.uuid,
      recordingFileId: args.meeting.file.id,
      topic: args.meeting.topic,
      startTime: args.meeting.startTime,
      status: "importing",
    }));
  const queued = await enqueueJob(ctx, {
    organizationId,
    stepId: "storage-upload-s3",
    input: {
      file_url: args.meeting.file.downloadUrl,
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
    contentType: args.meeting.file.contentType,
    size: args.meeting.file.size,
    status: "uploading",
    createdBy: connection.userId,
    source: "zoom",
  });
  await ctx.db.patch(queued.jobId, { zoomImportId: importId });
  await ctx.db.patch(importId, {
    connectionId: connection._id,
    status: "importing",
    uploadId,
    jobId: queued.jobId,
    error: undefined,
    downloadTokenCipher: args.downloadTokenCipher,
  });
  // Sent on separately, so bringing in several files never clashes with jobs other
  // work on the team is starting or finishing at the same moment.
  await ctx.scheduler.runAfter(0, internal.automations.jobs.pumpTeam, { organizationId });
  return "started";
}
