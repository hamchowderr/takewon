import { v, type ObjectType } from "convex/values";
import { isDriveId, type PickedDriveFile } from "../googleDrive";
import { googleUrls } from "../googleMeet";
import { startCloudImport } from "../cloudImport";
import type { MutationCtx } from "../../_generated/server";

export const fileValidator = v.object({
  fileId: v.string(),
  name: v.string(),
  size: v.number(),
  contentHash: v.string(),
  contentType: v.string(),
  modifiedAt: v.number(),
});

export function fileArgs(file: PickedDriveFile) {
  const { fileId, name, size, contentHash, contentType, modifiedAt } = file;
  return { fileId, name, size, contentHash, contentType, modifiedAt };
}

export type StartOutcome = "started" | "already" | "duplicate" | "no_toolkit" | "gone";

/** Where the toolkit fetches a Drive file from, with the member's sign-in as a header. */
export function downloadUrl(fileId: string): string {
  return `${googleUrls().drive}/files/${fileId}?alt=media&supportsAllDrives=true`;
}

export const startImportArgs = {
  connectionId: v.id("googleDriveConnections"),
  file: fileValidator,
};

export async function startDriveImport(
  ctx: MutationCtx,
  args: ObjectType<typeof startImportArgs>,
): Promise<StartOutcome> {
  const connection = await ctx.db.get(args.connectionId);
  if (!connection) return "gone";
  const { organizationId } = connection;
  const { file } = args;
  if (!isDriveId(file.fileId)) return "gone";
  const before = (
    await ctx.db
      .query("googleDriveImports")
      .withIndex("by_file", (q) => q.eq("organizationId", organizationId).eq("fileId", file.fileId))
      .order("desc")
      .take(10)
  ).find((one) => one.contentHash === file.contentHash);
  if (before && before.status !== "failed") return "already";
  return await startCloudImport(ctx, {
    table: "googleDriveImports",
    before,
    fields: {
      organizationId,
      connectionId: connection._id,
      fileId: file.fileId,
      name: file.name,
      contentHash: file.contentHash,
      size: file.size,
      modifiedAt: file.modifiedAt,
    },
    contentType: file.contentType,
    fileUrl: downloadUrl(file.fileId),
    createdBy: connection.userId,
  });
}
