import { teamFolder } from "@takewon/automation-core";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { enqueueJob, pump } from "./queue";
import { freeUploadKey } from "./uploadKeys";

/**
 * Bringing one file in from a cloud drive (Dropbox, OneDrive, Google Drive): a file whose
 * contents are already in Uploads is marked a duplicate; otherwise an upload is recorded
 * and the toolkit streams the file into the team's folder.
 */

type ImportTable = "dropboxImports" | "oneDriveImports" | "googleDriveImports";

/** The field on a job that points back at the import it carries. */
const JOB_LINK = {
  dropboxImports: "dropboxImportId",
  oneDriveImports: "oneDriveImportId",
  googleDriveImports: "googleDriveImportId",
} as const;

/** Where the drive's files land in Uploads, and how the upload says it came. */
const LANDING = {
  dropboxImports: { folder: "Uploads/Dropbox/", source: "dropbox" },
  oneDriveImports: { folder: "Uploads/OneDrive/", source: "onedrive" },
  googleDriveImports: { folder: "Uploads/Google Drive/", source: "google_drive" },
} as const;

type ImportFields<T extends ImportTable> = Omit<
  Doc<T>,
  "_id" | "_creationTime" | "status" | "uploadId" | "jobId" | "error"
>;

export async function startCloudImport<T extends ImportTable>(
  ctx: MutationCtx,
  args: {
    table: T;
    /** This file's last import with the same contents, when it failed: tried again. */
    before: Doc<T> | undefined;
    fields: ImportFields<T>;
    contentType: string;
    /** The address the toolkit fetches the file from. */
    fileUrl: string;
    createdBy: string;
    /**
     * Put the job in line by its own mutation instead of here. The line is shared by every
     * team, so doing it here can clash with other teams' jobs being added and lose the
     * import (Dropbox).
     */
    lineUpLater?: boolean;
  },
): Promise<"started" | "duplicate" | "no_toolkit"> {
  const { table, before, fields } = args;
  const { organizationId, contentHash, name, size } = fields;
  // A union of tables can't be inserted into by type; each call site is one table.
  const db = ctx.db as unknown as {
    insert: (table: ImportTable, value: object) => Promise<Id<T>>;
    patch: (id: Id<T>, value: object) => Promise<void>;
  };
  if (contentHash) {
    const anyTable: ImportTable = table;
    const same = (
      await ctx.db
        .query(anyTable)
        .withIndex("by_hash", (q) =>
          q.eq("organizationId", organizationId).eq("contentHash", contentHash),
        )
        .take(10)
    ).find((one) => one.status === "done" || one.status === "importing");
    if (same) {
      const duplicate = {
        ...fields,
        status: "duplicate" as const,
        ...(same.uploadId ? { uploadId: same.uploadId } : {}),
        error: undefined,
      };
      if (before) await db.patch(before._id, duplicate);
      else await db.insert(table, duplicate);
      return "duplicate";
    }
  }

  const { folder, source } = LANDING[table];
  const key = await freeUploadKey(ctx, organizationId, folder, name);
  const importId = before?._id ?? (await db.insert(table, { ...fields, status: "importing" }));
  const queued = await enqueueJob(ctx, {
    organizationId,
    stepId: "storage-upload-s3",
    input: {
      file_url: args.fileUrl,
      // The toolkit names files by their key in the bucket: the team's own folder.
      filename: `${teamFolder(organizationId)}${key}`,
    },
    createdBy: args.createdBy,
  });
  if (!queued.ok) {
    await db.patch(importId, {
      ...fields,
      status: "failed",
      error:
        queued.code === "no_toolkit"
          ? "Connect your toolkit first, so there is somewhere for files to go."
          : queued.message,
    });
    return "no_toolkit";
  }
  const uploadId = await ctx.db.insert("uploads", {
    organizationId,
    key,
    fileName: name,
    contentType: args.contentType,
    size,
    status: "uploading",
    createdBy: args.createdBy,
    source,
  });
  await ctx.db.patch(queued.jobId, { [JOB_LINK[table]]: importId });
  await db.patch(importId, {
    ...fields,
    status: "importing",
    uploadId,
    jobId: queued.jobId,
    error: undefined,
  });
  if (args.lineUpLater) {
    await ctx.scheduler.runAfter(0, internal.jobs.pumpTeam, { organizationId });
  } else {
    await pump(ctx, organizationId);
  }
  return "started";
}
