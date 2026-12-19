import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { addUploadToLibrary } from "./library";

/**
 * An upload the team already has with the very same file: the same size in bytes. A
 * recording shared with a member may already be in, brought in by the teammate who
 * organized the meeting. Recordings are hundreds of megabytes, so sizes do not repeat.
 */
export async function sameFileIn(
  ctx: Pick<QueryCtx, "db">,
  organizationId: string,
  size: number,
): Promise<Doc<"uploads"> | null> {
  if (size <= 0) return null;
  const same = await ctx.db
    .query("uploads")
    .withIndex("by_organization_and_size", (q) =>
      q.eq("organizationId", organizationId).eq("size", size),
    )
    .take(10);
  return same.find((one) => one.purpose !== "brand") ?? null;
}

/** The fields on a job that point back at the import it carries, and what it brings in. */
const IMPORT_LINKS = [
  ["zoomImportId", "recording"],
  ["googleMeetImportId", "recording"],
  ["microsoftImportId", "recording"],
  ["dropboxImportId", "file"],
  ["googleDriveImportId", "file"],
  ["oneDriveImportId", "file"],
] as const;

function importOf(job: Doc<"jobs">) {
  for (const [field, what] of IMPORT_LINKS) {
    const id = job[field];
    if (id) return { id, what };
  }
  return null;
}

/**
 * The toolkit finished (or gave up on) the job bringing a recording or a drive file in.
 * A finished one becomes a ready upload: it joins the Library, its details are read, and
 * upload automations start. A failed one says why, and its half-made upload goes.
 */
export async function onImportJobFinished(
  ctx: MutationCtx,
  job: Doc<"jobs">,
  ok: boolean,
  error: string | null,
): Promise<void> {
  const link = importOf(job);
  if (!link) return;
  const found = await ctx.db.get(link.id);
  if (!found || found.jobId !== job._id) return;
  // A Zoom download token is only needed while the file comes in.
  if (job.zoomImportId) await ctx.db.patch(job.zoomImportId, { downloadTokenCipher: undefined });
  const upload = found.uploadId ? await ctx.db.get(found.uploadId) : null;
  if (!ok || !upload) {
    await ctx.db.patch(found._id, {
      status: "failed",
      error: error ?? `The ${link.what} could not be brought in.`,
    });
    if (upload?.status === "uploading") await ctx.db.delete(upload._id);
    return;
  }
  await ctx.db.patch(found._id, { status: "done" });
  if (upload.status === "ready") return;
  await ctx.db.patch(upload._id, { status: "ready" });
  await addUploadToLibrary(ctx, { ...upload, status: "ready" });
  await ctx.scheduler.runAfter(0, internal.library.storage.readDetails, { uploadId: upload._id });
}
