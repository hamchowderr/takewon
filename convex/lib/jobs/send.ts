import {
  TRANSCRIPT_MIN_MS,
  transcriptLimitMs,
  transcriptTooSlowError,
} from "@takewon/automation-core";
import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import { type ActionCtx, type MutationCtx } from "../../_generated/server";
import { decryptSecret } from "../crypto";
import { stopOnToolkit } from "./stop";

import { googleMeetDownloadHeaders } from "../googleMeetApp/tokens";

import { googleDriveDownloadHeaders } from "../googleDriveApp/tokens";
import { downloadUrlFor as oneDriveDownloadUrlFor } from "../../integrations/oneDriveFiles";
import { downloadHeadersFor } from "../zoomApp/tokens";
import { downloadUrlFor as dropboxDownloadUrlFor } from "../dropboxApi";
import { downloadUrlFor } from "../microsoftGraph";

/**
 * A job bringing in a Zoom recording gets the sign-in the toolkit sends to Zoom only now,
 * as it is sent, so the token is never stored with the job.
 */
export async function withZoomSignIn(
  ctx: ActionCtx,
  job: Doc<"jobs">,
  input: unknown,
): Promise<unknown> {
  if (!input || typeof input !== "object") return input;
  if (job.zoomImportId) {
    return { ...input, download_headers: await downloadHeadersFor(ctx, job.zoomImportId) };
  }
  // Likewise a Google Meet recording, fetched from the organizer's Drive.
  if (job.googleMeetImportId) {
    return {
      ...input,
      download_headers: await googleMeetDownloadHeaders(ctx, job.googleMeetImportId),
    };
  }
  // Likewise a file from a watched Google Drive folder.
  if (job.googleDriveImportId) {
    return {
      ...input,
      download_headers: await googleDriveDownloadHeaders(ctx, job.googleDriveImportId),
    };
  }
  return input;
}

/**
 * A job bringing in a Teams recording gets a fresh OneDrive download link only now, as
 * it is sent: the link works without a sign-in for a short while, so it is never kept.
 */
export async function withMicrosoftLink(
  ctx: ActionCtx,
  job: Doc<"jobs">,
  input: unknown,
): Promise<unknown> {
  if (!input || typeof input !== "object") return input;
  if (job.microsoftImportId) {
    return { ...input, file_url: await downloadUrlFor(ctx, job.microsoftImportId) };
  }
  // Likewise a file from a watched Dropbox folder: a four-hour link, never kept.
  if (job.dropboxImportId) {
    return { ...input, file_url: await dropboxDownloadUrlFor(ctx, job.dropboxImportId) };
  }
  // And a file from a watched OneDrive folder: a short-lived link, never kept.
  if (job.oneDriveImportId) {
    return { ...input, file_url: await oneDriveDownloadUrlFor(ctx, job.oneDriveImportId) };
  }
  return input;
}

/**
 * A download from a video site gets the team's cookies for that site (Site Sign-Ins) only
 * now, as it is sent, unless the step was given cookies of its own.
 */
export async function withVideoCookies(
  ctx: ActionCtx,
  job: Doc<"jobs">,
  input: unknown,
): Promise<unknown> {
  if (job.stepId !== "media-download" || !input || typeof input !== "object") return input;
  if ((input as { cookie?: unknown }).cookie) return input;
  const url = (input as { media_url?: unknown }).media_url;
  if (typeof url !== "string") return input;
  const cipher: string | null = await ctx.runQuery(internal.integrations.videoCookies.forJob, {
    organizationId: job.organizationId,
    url,
  });
  return cipher ? { ...input, cookie: await decryptSecret(cipher) } : input;
}

/**
 * A library file's transcript that has run past its limit for the video's length
 * (transcriptLimitMs) is stopped, even while the toolkit still says it is running: a slow
 * or busy server once kept a 64-minute video "running" for four hours. Returns whether it
 * was stopped. The toolkit is asked to cancel it too, so its worker is free for other jobs.
 */
export async function stopSlowTranscript(
  ctx: MutationCtx,
  job: Doc<"jobs">,
  now: number,
): Promise<boolean> {
  if (job.stepId !== "media-transcribe" || !job.libraryItemId) return false;
  const since = job.startedAt ?? job.dispatchedAt;
  if (since === null || since === undefined) return false;
  // Cheap first: no video is allowed under the shortest limit.
  if (now - since < TRANSCRIPT_MIN_MS) return false;
  const item = await ctx.db.get(job.libraryItemId);
  const duration = item?.details?.duration ?? null;
  if (now - since < transcriptLimitMs(duration)) return false;
  await stopOnToolkit(ctx, job);
  await ctx.scheduler.runAfter(0, internal.automations.jobs.finish, {
    jobId: job._id,
    ok: false,
    error: transcriptTooSlowError(now - since, duration),
  });
  return true;
}
