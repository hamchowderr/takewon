import { ConvexError } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { type ActionCtx, type QueryCtx } from "../../_generated/server";
import { DRIVE_ITEM_FIELDS, type DriveItem, FOLDER_MIME, pickDriveFile } from "../googleDrive";
import { googleUrls } from "../googleMeet";
import { accessTokenFor } from "./tokens";

/** How many items each request to Drive asks for (Drive's most for files.list). */
export const DRIVE_PAGE = 1000;
/** A scan reads at most this many pages, so a huge Drive still answers in time. */
export const SCAN_PAGES = 30;
/** How many folders a scan lists, the fullest first. */
export const MAX_SCAN_FOLDERS = 300;
/** At most this many folders are watched per member. */
export const MAX_FOLDERS = 100;
/** How many folders one press can bring in. */
export const MAX_PULL_FOLDERS = 50;
/** At most this many files are brought over in one press. */
export const MAX_BRING = 500;
/** A check reads at most this many pages of changes; the rest wait for the next one. */
export const CHANGE_PAGES = 10;

/** Files that are videos, sounds or pictures. Drive filters by type before paging. */
export const MEDIA_QUERY =
  "trashed = false and (mimeType contains 'video/' or mimeType contains 'audio/' or mimeType contains 'image/')";

/**
 * A scan reads videos, sounds and pictures as three lists side by side, since Drive pages
 * one list at a time and a big Drive takes many pages.
 */
const MEDIA_KINDS = ["video", "audio", "image"] as const;

function kindQuery(kind: (typeof MEDIA_KINDS)[number]): string {
  return `trashed = false and mimeType contains '${kind}/'`;
}

/** Files on shared drives the member can reach count too. */
export const ALL_DRIVES = { supportsAllDrives: "true", includeItemsFromAllDrives: "true" };

class DriveRefused extends Error {
  constructor(readonly status: number) {
    super(`Google Drive answered HTTP ${status}.`);
  }
}

export async function driveGet<T>(token: string, path: string, params: Record<string, string>) {
  const url = new URL(`${googleUrls().drive}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) throw new DriveRefused(response.status);
  return (await response.json()) as T;
}

export interface FilesPage {
  files?: DriveItem[];
  nextPageToken?: string;
}

/** Every page of a files.list query, up to `pages` pages. */
export async function listAll(
  token: string,
  q: string,
  fields: string,
  pages: number,
): Promise<{ items: DriveItem[]; partial: boolean }> {
  const items: DriveItem[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < pages; page++) {
    const body = await driveGet<FilesPage>(token, "files", {
      q,
      pageSize: String(DRIVE_PAGE),
      fields: `nextPageToken,files(${fields})`,
      ...ALL_DRIVES,
      ...(pageToken ? { pageToken } : {}),
    });
    items.push(...(body.files ?? []));
    pageToken = body.nextPageToken;
    if (!pageToken) return { items, partial: false };
  }
  return { items, partial: true };
}

export type Mine = { row: Doc<"googleDriveConnections">; folders: Doc<"googleDriveFolders">[] };

export async function foldersOf(
  ctx: Pick<QueryCtx, "db">,
  connectionId: Id<"googleDriveConnections">,
) {
  return await ctx.db
    .query("googleDriveFolders")
    .withIndex("by_connection", (q) => q.eq("connectionId", connectionId))
    .take(MAX_FOLDERS);
}

export async function signedIn(
  ctx: ActionCtx,
  row: Doc<"googleDriveConnections">,
): Promise<string> {
  try {
    return await accessTokenFor(ctx, row._id);
  } catch (error) {
    throw new ConvexError({ code: "drive_sign_in", message: (error as Error).message });
  }
}

export function refusedMessage(error: unknown, what: string): string {
  return error instanceof DriveRefused
    ? `Google Drive did not list ${what} (HTTP ${error.status}).`
    : "Google Drive could not be reached.";
}

export interface DriveMediaFolder {
  folderId: string;
  name: string;
  /** Videos, sounds and pictures right in this folder. */
  files: number;
  /** Of those, how many are not in Uploads yet. */
  fresh: number;
  watched: boolean;
}

type ScannedFolder = Omit<DriveMediaFolder, "watched">;

/**
 * Reads the member's whole Drive (shared drives too) and lists every folder that has
 * videos, sounds or pictures right in it, with how many and how many are new to Uploads.
 */
export async function readDrive(
  ctx: ActionCtx,
  row: Doc<"googleDriveConnections">,
): Promise<{ folders: ScannedFolder[]; partial: boolean }> {
  const done = await ctx.runQuery(internal.integrations.googleDrive.brought, {
    organizationId: row.organizationId,
  });
  const files = new Set(done.files);
  const hashes = new Set(done.hashes);
  const token = await signedIn(ctx, row);
  let lists: { items: DriveItem[]; partial: boolean }[];
  let folders: DriveItem[];
  try {
    const [folderList, ...mediaLists] = await Promise.all([
      listAll(token, `mimeType = '${FOLDER_MIME}' and trashed = false`, "id,name", 10),
      ...MEDIA_KINDS.map((kind) => listAll(token, kindQuery(kind), DRIVE_ITEM_FIELDS, SCAN_PAGES)),
    ]);
    folders = folderList.items;
    lists = mediaLists;
  } catch (error) {
    throw new ConvexError({
      code: "drive_refused",
      message: refusedMessage(error, "your files"),
    });
  }
  const names = new Map(folders.map((one) => [one.id ?? "", one.name ?? ""]));
  const counts = new Map<string, ScannedFolder>();
  for (const item of lists.flatMap((list) => list.items)) {
    const picked = pickDriveFile(item);
    // A file shared with the member but not in any of their folders has no folder here.
    const folderId = picked?.parents[0];
    if (!picked || !folderId) continue;
    const row = counts.get(folderId) ?? {
      folderId,
      name: names.get(folderId) || "My Drive",
      files: 0,
      fresh: 0,
    };
    row.files++;
    const isIn =
      files.has(`${picked.fileId}:${picked.contentHash}`) ||
      (picked.contentHash !== "" && hashes.has(picked.contentHash));
    if (!isIn) row.fresh++;
    counts.set(folderId, row);
  }
  return {
    folders: [...counts.values()]
      .sort((a, b) => b.files - a.files || a.name.localeCompare(b.name))
      .slice(0, MAX_SCAN_FOLDERS),
    partial: lists.some((list) => list.partial),
  };
}

/** Where Drive's list of changes starts now: files added after this are found by checks. */
export async function startToken(token: string): Promise<string> {
  const body = await driveGet<{ startPageToken?: string }>(token, "changes/startPageToken", {
    supportsAllDrives: "true",
  });
  if (!body.startPageToken) throw new DriveRefused(500);
  return body.startPageToken;
}
