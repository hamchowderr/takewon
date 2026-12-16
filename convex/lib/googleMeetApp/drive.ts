import { ConvexError } from "convex/values";
import {
  DRIVE_FILE_FIELDS,
  DRIVE_RECORDINGS_QUERY,
  type DriveFile,
  googleUrls,
  isDriveFileId,
  meetingTitle,
  minutesOfFile,
  sharedByOf,
  timeOf,
} from "../googleMeet";
import { DRIVE_PAGE, FALLBACK_TOPIC } from "./app";
import { GoogleSignInError } from "./tokens";

export class GoogleRefused extends Error {
  constructor(readonly status: number) {
    super(`Google answered HTTP ${status}.`);
  }
}

export async function getJson<T>(url: string | URL, token: string): Promise<T> {
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) throw new GoogleRefused(response.status);
  return (await response.json()) as T;
}

/** One finished recording, ready to bring in: the meeting it came from and its file. */
export interface FoundRecording {
  /** Meet's name for it, when it was found through Meet rather than in Drive. */
  recordingName?: string;
  driveFileId: string;
  topic: string;
  startTime: number;
  minutes: number | null;
  size: number;
  contentType: string;
  /** Who shared it, when it is in someone else's Drive. */
  sharedBy?: string | null;
}

/** A Meet recording found in Drive, ready to bring in. */
export function fromDriveFile(file: DriveFile): FoundRecording | null {
  if (!file.id || !isDriveFileId(file.id) || file.trashed) return null;
  if (!file.mimeType?.startsWith("video/")) return null;
  const minutes = minutesOfFile(file);
  // Drive has the file from when the recording finished saving: the meeting began about
  // its length before that.
  const saved = timeOf(file.createdTime, Date.now());
  return {
    driveFileId: file.id,
    topic: meetingTitle(file.name) || FALLBACK_TOPIC,
    startTime: minutes ? saved - minutes * 60_000 : saved,
    minutes,
    size: Number(file.size ?? 0) || 0,
    contentType: file.mimeType,
    sharedBy: sharedByOf(file),
  };
}

/** One page of the person's Meet recordings in Drive, newest first. */
export async function recordingsInDrive(
  token: string,
  pageToken: string | undefined,
  narrower = "",
): Promise<{ found: FoundRecording[]; nextPageToken: string | null }> {
  const url = new URL(`${googleUrls().drive}/files`);
  url.searchParams.set("q", DRIVE_RECORDINGS_QUERY + narrower);
  url.searchParams.set("orderBy", "createdTime desc");
  url.searchParams.set("pageSize", String(DRIVE_PAGE));
  url.searchParams.set("fields", `nextPageToken,files(${DRIVE_FILE_FIELDS})`);
  url.searchParams.set("supportsAllDrives", "true");
  url.searchParams.set("includeItemsFromAllDrives", "true");
  if (pageToken) url.searchParams.set("pageToken", pageToken);
  const body = await getJson<{ files?: DriveFile[]; nextPageToken?: string }>(url, token);
  const found: FoundRecording[] = [];
  for (const file of body.files ?? []) {
    const one = fromDriveFile(file);
    if (one) found.push(one);
  }
  return { found, nextPageToken: body.nextPageToken ?? null };
}

/**
 * Meet recordings other people shared with the person that Meet saved since `since`.
 * Their own are found the same way (see below).
 */
export async function sharedSince(token: string, since: number): Promise<FoundRecording[]> {
  const narrower = ` and not 'me' in owners and createdTime > '${new Date(since).toISOString()}'`;
  const found: FoundRecording[] = [];
  let pageToken: string | null = null;
  for (let page = 0; page < 5; page++) {
    const one = await recordingsInDrive(token, pageToken ?? undefined, narrower);
    found.push(...one.found);
    pageToken = one.nextPageToken;
    if (!pageToken) break;
  }
  return found;
}

/**
 * The person's own Meet recordings that Meet saved to their Drive since `since`, newest
 * first. Read from Drive alone, so the dashboard needs no access to the meetings
 * themselves.
 */
export async function recordingsSince(token: string, since: number): Promise<FoundRecording[]> {
  const narrower = ` and 'me' in owners and createdTime > '${new Date(since).toISOString()}'`;
  const found: FoundRecording[] = [];
  let pageToken: string | null = null;
  for (let page = 0; page < 5; page++) {
    const one = await recordingsInDrive(token, pageToken ?? undefined, narrower);
    found.push(...one.found);
    pageToken = one.nextPageToken;
    if (!pageToken) break;
  }
  return found;
}

/** Google's answer turned into something to tell the person. */
export function asConvexError(error: unknown): ConvexError<{ code: string; message: string }> {
  if (error instanceof GoogleSignInError) {
    return new ConvexError({ code: "google_sign_in", message: error.message });
  }
  if (error instanceof GoogleRefused) {
    return new ConvexError({
      code: "google_refused",
      message:
        error.status === 403
          ? "Google did not let the dashboard see your meetings. Connect Google Meet again and allow everything it asks for."
          : `Google did not list your recordings (HTTP ${error.status}). Try again.`,
    });
  }
  return new ConvexError({
    code: "unreachable",
    message: "Google could not be reached. Try again.",
  });
}
