import { MAX_FILE_BYTES, MAX_FILE_TEXT, planParts, type PartsPlan } from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";
import { presign, startPartsUpload, type Bucket } from "../bucket";

export const UPLOAD_LINK_SECONDS = 60 * 60;
// The longest a signed link may live (SigV4 limit). Long enough for a job to fetch it.
export const READ_LINK_SECONDS = 7 * 24 * 60 * 60;
// Parts are signed in batches as the browser goes, so links never sit unused for long.
export const MAX_PARTS_PER_SIGN = 100;
// Previews in the Library: long enough for a working session, then asked for again.
export const PREVIEW_LINK_SECONDS = 6 * 60 * 60;
export const MAX_PREVIEW_LINKS = 25;

export const NO_STORAGE = "Connect your toolkit first, so there is somewhere for your files to go.";

/** The apps the desktop app brings files in from, each its own folder in Uploads. */
export const FROM_COMPUTER = [
  "Zoom",
  "OBS",
  "Screen Recordings",
  "CapCut",
  "Downloads",
  "Google Drive",
  "OneDrive",
  "Dropbox",
  "iCloud Drive",
  "This Computer",
] as const;
export const fromComputerValidator = v.union(...FROM_COMPUTER.map((name) => v.literal(name)));

/** What the browser needs to send a new upload: one link, or the plan for sending it in parts. */
export const sendPlanValidator = {
  uploadUrl: v.union(v.null(), v.string()),
  parts: v.union(v.null(), v.object({ partSize: v.number(), partCount: v.number() })),
};

/** Refuses a size the bucket cannot take. */
export function checkUploadSize(size: number) {
  if (!(size > 0) || size > MAX_FILE_BYTES) {
    throw new ConvexError({ code: "too_large", message: `Files can be up to ${MAX_FILE_TEXT}.` });
  }
}

/**
 * Gets a new upload ready to send: a PUT link for a small file, or an upload in parts for a
 * big one (its parts are signed later, a batch at a time).
 */
export async function prepareSend(
  bucket: Bucket,
  key: string,
  size: number,
  contentType: string,
  // In parts whatever the size: a copy made here, a part at a time, never holds the
  // whole file (an action has little memory).
  inParts = false,
): Promise<{ uploadUrl: string | null; parts: PartsPlan | null; partsUploadId: string | null }> {
  const parts = planParts(size) ?? (inParts ? { partSize: size, partCount: 1 } : null);
  if (!parts) {
    return {
      uploadUrl: await presign(bucket, "PUT", key, UPLOAD_LINK_SECONDS),
      parts,
      partsUploadId: null,
    };
  }
  return {
    uploadUrl: null,
    parts,
    partsUploadId: await startPartsUpload(bucket, key, contentType),
  };
}
