import {
  BRAND_FOLDER,
  type EditStrength,
  type PartsPlan,
  UPLOADS_FOLDER,
} from "@takewon/automation-core";
import { ConvexError } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import { type ActionCtx } from "../../_generated/server";
import { bucketOf } from "../bucket";
import { NO_STORAGE, FROM_COMPUTER, checkUploadSize, prepareSend } from "./send";

/** A chat app an upload came from, through the upload page the agent sent (chatUploads.ts). */
export type UploadSource = "slack" | "discord" | "telegram" | "teams_chat";

/**
 * Starts an upload for someone already known to be on the team: records the file and
 * gets the one-time link (or the plan for parts) the bytes go to.
 */
export async function startUploadAs(
  ctx: ActionCtx,
  args: {
    organizationId: string;
    userId: string;
    fileName: string;
    contentType: string;
    size: number;
    purpose?: "brand" | "chat";
    skipAutomations?: Doc<"automations">["_id"][];
    brandAsMe?: boolean;
    editStyle?: { id: string; strength: EditStrength };
    source?: UploadSource;
    inParts?: boolean;
    fromComputer?: (typeof FROM_COMPUTER)[number];
  },
): Promise<{ uploadId: Doc<"uploads">["_id"]; uploadUrl: string | null; parts: PartsPlan | null }> {
  checkUploadSize(args.size);
  const storage = await ctx.runQuery(internal.library.storage.load, {
    organizationId: args.organizationId,
  });
  if (!storage) throw new ConvexError({ code: "no_storage", message: NO_STORAGE });
  if (args.fromComputer) {
    const already: boolean = await ctx.runQuery(internal.library.storage.hasSameSize, {
      organizationId: args.organizationId,
      size: args.size,
    });
    if (already) {
      throw new ConvexError({
        code: "already_in",
        message: "A file of exactly this size is already in Uploads.",
      });
    }
  }
  // Inside the team's own folder, like every key (see lib/bucket.ts).
  // Its own name, in Uploads (brand files in Brand), never on top of another file.
  const key: string = await ctx.runQuery(internal.library.storage.freeKey, {
    organizationId: args.organizationId,
    folder:
      args.purpose === "brand"
        ? BRAND_FOLDER
        : args.purpose === "chat"
          ? `${UPLOADS_FOLDER}Chat/`
          : args.fromComputer
            ? `${UPLOADS_FOLDER}${args.fromComputer}/`
            : UPLOADS_FOLDER,
    fileName: args.fileName,
  });
  const contentType = args.contentType || "application/octet-stream";
  const plan = await prepareSend(
    await bucketOf(storage),
    key,
    args.size,
    contentType,
    args.inParts,
  );
  const uploadId = await ctx.runMutation(internal.library.storage.recordUpload, {
    organizationId: args.organizationId,
    key,
    fileName: args.fileName.slice(0, 200),
    contentType,
    size: args.size,
    createdBy: args.userId,
    ...(args.purpose ? { purpose: args.purpose } : {}),
    ...(args.source ? { source: args.source } : {}),
    ...(plan.partsUploadId ? { partsUploadId: plan.partsUploadId } : {}),
    ...(args.skipAutomations?.length
      ? { skipAutomations: args.skipAutomations.slice(0, 100) }
      : {}),
    ...(args.brandAsMe && args.purpose !== "brand" ? { brandUserId: args.userId } : {}),
    ...(args.editStyle ? { editStyle: args.editStyle } : {}),
  });
  return { uploadId, uploadUrl: plan.uploadUrl, parts: plan.parts };
}
