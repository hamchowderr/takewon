import { ConvexError, v, type ObjectType } from "convex/values";
import { internal } from "../../_generated/api";
import { type ActionCtx, type QueryCtx } from "../../_generated/server";
import { DRIVE_FILE_FIELDS, type DriveFile, googleUrls, isDriveFileId } from "../googleMeet";
import { SCAN_PAGES, BRING_MAX } from "./app";
import {
  GoogleRefused,
  getJson,
  type FoundRecording,
  fromDriveFile,
  recordingsInDrive,
  asConvexError,
} from "./drive";
import { accessTokenFor } from "./tokens";

/** What happened to each recording asked for in one press. */
export interface BroughtOver {
  started: number;
  already: number;
  duplicate: number;
  missing: number;
}

/** How many pictures one call fetches at most, and how big one may be. */
export const THUMBNAILS_MAX = 24;
const THUMBNAIL_BYTES_MAX = 300_000;

/** Drive's picture of one recording as a data address, or null when there is none. */
export async function thumbnailOf(token: string, driveFileId: string): Promise<string | null> {
  if (!isDriveFileId(driveFileId)) return null;
  try {
    const file = await getJson<DriveFile>(
      `${googleUrls().drive}/files/${driveFileId}?fields=hasThumbnail,thumbnailLink&supportsAllDrives=true`,
      token,
    );
    if (!file.thumbnailLink) return null;
    // The address is short-lived and needs the person's sign-in, so it is read here and
    // passed on as the picture itself.
    const response = await fetch(file.thumbnailLink, {
      headers: { authorization: `Bearer ${token}` },
    });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.startsWith("image/")) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > THUMBNAIL_BYTES_MAX) return null;
    let text = "";
    for (let at = 0; at < bytes.length; at += 0x8000) {
      text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    }
    return `data:${type.split(";")[0]};base64,${btoa(text)}`;
  } catch {
    return null;
  }
}

export type Standing = "new" | "brought" | "duplicate";

export interface PastRecording {
  driveFileId: string;
  topic: string;
  startTime: number;
  minutes: number | null;
  size: number;
  standing: Standing;
  sharedBy: string | null;
}

/**
 * The Drive files a team has brought in already (or is bringing in). With `failed`, also
 * those that did not come in: the automatic check leaves those for a person to retry.
 */
export async function broughtFiles(
  ctx: Pick<QueryCtx, "db">,
  organizationId: string,
  { failed = false } = {},
): Promise<string[]> {
  const imports = await ctx.db
    .query("googleMeetImports")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .order("desc")
    .take(500);
  return imports.filter((one) => failed || one.status !== "failed").map((one) => one.driveFileId);
}

export const pastRecordingsArgs = { organizationId: v.string() };

export async function listPastRecordings(
  ctx: ActionCtx,
  args: ObjectType<typeof pastRecordingsArgs>,
): Promise<{ recordings: PastRecording[]; complete: boolean }> {
  const { connectionId } = await ctx.runQuery(internal.integrations.googleMeet.mine, {
    organizationId: args.organizationId,
  });
  const found: FoundRecording[] = [];
  let pageToken: string | null = null;
  try {
    const token = await accessTokenFor(ctx, connectionId);
    for (let page = 0; page < SCAN_PAGES; page++) {
      const one = await recordingsInDrive(token, pageToken ?? undefined);
      found.push(...one.found);
      pageToken = one.nextPageToken;
      if (!pageToken) break;
    }
  } catch (error) {
    throw asConvexError(error);
  }
  const standings: Standing[] = [];
  // Asked in parts, so one query never reads too much.
  for (let at = 0; at < found.length; at += 200) {
    standings.push(
      ...(await ctx.runQuery(internal.integrations.googleMeet.standing, {
        organizationId: args.organizationId,
        files: found
          .slice(at, at + 200)
          .map((one) => ({ driveFileId: one.driveFileId, size: one.size })),
      })),
    );
  }
  return {
    recordings: found.map((one, at) => ({
      driveFileId: one.driveFileId,
      topic: one.topic,
      startTime: one.startTime,
      minutes: one.minutes,
      size: one.size,
      standing: standings[at],
      sharedBy: one.sharedBy ?? null,
    })),
    complete: pageToken === null,
  };
}

export const bringInArgs = { organizationId: v.string(), driveFileIds: v.array(v.string()) };

export async function bringInRecordings(
  ctx: ActionCtx,
  args: ObjectType<typeof bringInArgs>,
): Promise<BroughtOver> {
  const { connectionId } = await ctx.runQuery(internal.integrations.googleMeet.mine, {
    organizationId: args.organizationId,
  });
  if (args.driveFileIds.length > BRING_MAX) {
    throw new ConvexError({
      code: "too_many",
      message: `Bring over at most ${BRING_MAX} recordings at a time.`,
    });
  }
  const ids = [...new Set(args.driveFileIds)];
  const counts: BroughtOver = { started: 0, already: 0, duplicate: 0, missing: 0 };
  let token: string;
  try {
    token = await accessTokenFor(ctx, connectionId);
  } catch (error) {
    throw asConvexError(error);
  }
  // A few at a time: Drive answers quickly, and the toolkit's queue takes it from there.
  const looked: (FoundRecording | null)[] = [];
  for (let at = 0; at < ids.length; at += 8) {
    const files = await Promise.all(
      ids.slice(at, at + 8).map(async (id): Promise<FoundRecording | null> => {
        if (!isDriveFileId(id)) return null;
        try {
          const file = await getJson<DriveFile>(
            `${googleUrls().drive}/files/${id}?fields=${DRIVE_FILE_FIELDS}&supportsAllDrives=true`,
            token,
          );
          return fromDriveFile(file);
        } catch (error) {
          if (error instanceof GoogleRefused && (error.status === 404 || error.status === 403)) {
            return null;
          }
          throw asConvexError(error);
        }
      }),
    );
    looked.push(...files);
  }
  const named = looked.filter((one): one is FoundRecording => one !== null);
  counts.missing += looked.length - named.length;
  for (const recording of named) {
    const outcome = await ctx.runMutation(internal.integrations.googleMeet.startImport, {
      connectionId,
      recording,
    });
    if (outcome === "no_toolkit") {
      throw new ConvexError({
        code: "no_toolkit",
        message: "Connect your toolkit first, so there is somewhere for recordings to go.",
      });
    }
    if (outcome === "started") counts.started++;
    else if (outcome === "duplicate") counts.duplicate++;
    else if (outcome === "already") counts.already++;
    else counts.missing++;
  }
  return counts;
}
