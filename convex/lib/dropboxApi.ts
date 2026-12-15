import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { type ActionCtx, type MutationCtx, type QueryCtx } from "../_generated/server";
import { decryptSecret, encryptSecret } from "./crypto";
import { apiArg, type DropboxEntry, type PickedFile, pickFile } from "./dropbox";
import { addUploadToLibrary } from "./library";
import { SendError } from "./bucketPieces";

/**
 * Dropbox, both ways. The dashboard has ONE Dropbox app (DROPBOX_APP_KEY and
 * DROPBOX_APP_SECRET), set up once by whoever runs it. Each member connects their own
 * Dropbox from Settings and picks the folders to watch: their own, or team folders on a
 * Dropbox team account. Dropbox tells the dashboard when something changes; each new
 * video, sound or picture in a watched folder is streamed by the team's toolkit straight
 * from Dropbox into the team's folder, and becomes an upload like any other. A check
 * every 15 minutes catches anything a notice missed.
 *
 * The other way: an automation switched to "Send to Dropbox" sends each finished run's
 * files to a Dropbox folder, in pieces for big files.
 */

/** A Dropbox sign-in started from Settings must come back within this long. */
export const START_TTL_MS = 15 * 60 * 1000;

/** An access token with less than this left is renewed before it is used. */
const RENEW_MS = 5 * 60 * 1000;

/** At most this many folders are watched per member. */
export const MAX_FOLDERS = 100;

/** At most this many files are listed when looking through watched folders by hand. */
const MAX_LISTED = 2000;

/** At most this many files are brought over in one press. */
export const MAX_BRING = 500;

/** What the dashboard asks Dropbox for: who you are, reading files, and adding files. */
export const DROPBOX_SCOPES = [
  "account_info.read",
  "files.metadata.read",
  "files.content.read",
  "files.content.write",
];

function base(name: string, fallback: string): string {
  return (process.env[name] ?? fallback).replace(/\/+$/, "");
}

export const authBase = () => base("DROPBOX_AUTH_URL", "https://www.dropbox.com");

export const apiBase = () => base("DROPBOX_API_URL", "https://api.dropboxapi.com");

const contentBase = () => base("DROPBOX_CONTENT_URL", "https://content.dropboxapi.com");

function site(): string {
  return (process.env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "");
}

/** Where Dropbox sends people back to after they sign in. */
export function redirectUri(): string {
  return `${site()}/dropbox/callback`;
}

/** Whether this dashboard has a Dropbox app set up. */
export function ready(): boolean {
  return Boolean(process.env.DROPBOX_APP_KEY && process.env.DROPBOX_APP_SECRET);
}

/** Back to Settings, saying how the Dropbox sign-in went. */
export function settingsUrl(result: string): string {
  const siteUrl = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
  return `${siteUrl}/settings/integrations/dropbox?dropbox=${encodeURIComponent(result)}`;
}

export function randomText(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function findMine(ctx: Pick<QueryCtx, "db">, organizationId: string, userId: string) {
  return await ctx.db
    .query("dropboxConnections")
    .withIndex("by_member", (q) => q.eq("organizationId", organizationId).eq("userId", userId))
    .unique();
}

export async function foldersOf(ctx: Pick<QueryCtx, "db">, connectionId: Id<"dropboxConnections">) {
  return await ctx.db
    .query("dropboxFolders")
    .withIndex("by_connection", (q) => q.eq("connectionId", connectionId))
    .take(MAX_FOLDERS);
}

interface DropboxTokens {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  account_id?: string;
}

/** Trades a code or a refresh token for an access token. Null when Dropbox refuses. */
export async function tokens(form: Record<string, string>): Promise<DropboxTokens | null> {
  const response = await fetch(`${apiBase()}/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.DROPBOX_APP_KEY ?? "",
      client_secret: process.env.DROPBOX_APP_SECRET ?? "",
      ...form,
    }).toString(),
  });
  const token = (response.ok ? await response.json() : {}) as Partial<DropboxTokens>;
  if (!token.access_token) return null;
  return token as DropboxTokens;
}

export class DropboxSignInError extends Error {}

/** A working access token for a connected Dropbox, renewed when it runs low. */
export async function accessTokenFor(
  ctx: ActionCtx,
  connectionId: Id<"dropboxConnections">,
): Promise<string> {
  const row: Doc<"dropboxConnections"> | null = await ctx.runQuery(
    internal.dropboxLink.connection,
    {
      connectionId,
    },
  );
  if (!row) throw new DropboxSignInError("This Dropbox is no longer connected.");
  if (row.expiresAt - Date.now() > RENEW_MS) return await decryptSecret(row.accessTokenCipher);
  const token = await tokens({
    grant_type: "refresh_token",
    refresh_token: await decryptSecret(row.refreshTokenCipher),
  });
  if (!token) {
    await ctx.runMutation(internal.dropboxLink.patchConnection, {
      connectionId,
      fields: { needsReconnect: true },
    });
    throw new DropboxSignInError(
      "Dropbox no longer accepts this account's sign-in. Connect it again in Settings.",
    );
  }
  await ctx.runMutation(internal.dropboxLink.patchConnection, {
    connectionId,
    fields: {
      accessTokenCipher: await encryptSecret(token.access_token),
      expiresAt: Date.now() + (token.expires_in ?? 14_400) * 1000,
    },
  });
  return token.access_token;
}

/**
 * For a Dropbox team account, requests are read from the top of the team space, so team
 * folders and the member's own folder show side by side. `home` reads from the member's
 * own folder instead, for files sent back to a folder nobody picked.
 */
function pathRoot(row: Doc<"dropboxConnections">, home = false): Record<string, string> {
  if (!row.rootNamespaceId || home) return {};
  return {
    "dropbox-api-path-root": JSON.stringify({ ".tag": "root", root: row.rootNamespaceId }),
  };
}

/** One of Dropbox's RPC requests: JSON in, JSON out. */
export async function rpc(
  token: string,
  row: Doc<"dropboxConnections">,
  path: string,
  body: unknown,
  options: { home?: boolean } = {},
): Promise<Response> {
  return await fetch(`${apiBase()}/2/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...pathRoot(row, options.home),
    },
    body: JSON.stringify(body),
  });
}

/** What Dropbox said went wrong, from a 409 answer: "path/not_found/..." and the like. */
export async function problemOf(response: Response): Promise<string> {
  try {
    const body = (await response.clone().json()) as { error_summary?: string };
    return body.error_summary ?? "";
  } catch {
    return "";
  }
}

export interface ListPage {
  entries?: DropboxEntry[];
  cursor?: string;
  has_more?: boolean;
}

export type Mine = { row: Doc<"dropboxConnections">; folders: Doc<"dropboxFolders">[] };

export async function signedIn(ctx: ActionCtx, row: Doc<"dropboxConnections">): Promise<string> {
  try {
    return await accessTokenFor(ctx, row._id);
  } catch (error) {
    throw new ConvexError({ code: "dropbox_sign_in", message: (error as Error).message });
  }
}

export interface DropboxFolderChoice {
  name: string;
  path: string;
  // A team folder (or a folder shared with the member), not one of their own.
  shared: boolean;
}

// Reading the whole Dropbox: one list of the folders that hold media, to tick and bring in.

/** How many entries a scan reads at most, so a huge Dropbox still answers in time. */
export const MAX_SCANNED = 40_000;

/** How many folders a scan lists, the fullest first. */
export const MAX_SCAN_FOLDERS = 300;

/** How many folders one press can bring in. */
export const MAX_PULL_FOLDERS = 50;

export interface DropboxMediaFolder {
  path: string;
  name: string;
  /** Videos, sounds and pictures right in this folder. */
  files: number;
  /** Of those, how many are not in Uploads yet. */
  fresh: number;
  watched: boolean;
}

/** "/A/B/clip.mp4" gives "/A/B"; a file at the very top gives "/". */
export function folderOfFile(path: string): string {
  const cut = path.lastIndexOf("/");
  return cut > 0 ? path.slice(0, cut) : "/";
}

/** A folder's path as Dropbox's requests take it: "" for the very top. */
function requestPath(folder: Pick<Doc<"dropboxFolders">, "path">): string {
  return folder.path === "/" ? "" : folder.path;
}

export async function latestCursor(
  token: string,
  row: Doc<"dropboxConnections">,
  folder: Doc<"dropboxFolders">,
): Promise<string | null> {
  const latest = await rpc(token, row, "files/list_folder/get_latest_cursor", {
    path: requestPath(folder),
    recursive: folder.recursive !== false,
    include_deleted: false,
  });
  return ((latest.ok ? await latest.json() : {}) as { cursor?: string }).cursor ?? null;
}

/**
 * The files added or changed in a watched folder since it was last read, and where to
 * read from next time. A folder whose place Dropbox no longer knows starts again from now.
 */
export async function changesIn(
  token: string,
  row: Doc<"dropboxConnections">,
  folder: Doc<"dropboxFolders">,
): Promise<{ files: PickedFile[]; cursor: string | null }> {
  if (!folder.cursor) return { files: [], cursor: await latestCursor(token, row, folder) };
  const files: PickedFile[] = [];
  let cursor = folder.cursor;
  for (let page = 0; page < 10; page++) {
    const response = await rpc(token, row, "files/list_folder/continue", { cursor });
    if (response.status === 409) {
      const problem = await problemOf(response);
      if (problem.startsWith("reset")) {
        return { files, cursor: await latestCursor(token, row, folder) };
      }
      return { files, cursor: null };
    }
    if (!response.ok) return { files, cursor: page === 0 ? null : cursor };
    const body = (await response.json()) as ListPage;
    for (const entry of body.entries ?? []) {
      const picked = pickFile(entry);
      if (picked) files.push(picked);
    }
    if (body.cursor) cursor = body.cursor;
    if (!body.has_more) break;
  }
  return { files, cursor };
}

// Bringing a file in.

export const fileValidator = v.object({
  fileId: v.string(),
  path: v.string(),
  name: v.string(),
  size: v.number(),
  contentHash: v.string(),
  contentType: v.string(),
  kind: v.union(v.literal("video"), v.literal("audio"), v.literal("image")),
  modifiedAt: v.number(),
});

export type StartOutcome = "started" | "already" | "duplicate" | "no_toolkit" | "gone";

/** The address a job keeps for a Dropbox file. Swapped for a fresh link as it is sent. */
export function fileAddress(fileId: string): string {
  return `${contentBase()}/2/files/download#${encodeURIComponent(fileId)}`;
}

/**
 * The address the toolkit fetches a file from: a link Dropbox makes for it that works
 * for four hours without a sign-in, asked for only as the job is sent, so it is never kept.
 */
export async function downloadUrlFor(
  ctx: ActionCtx,
  dropboxImportId: Id<"dropboxImports">,
): Promise<string> {
  const loaded: { found: Doc<"dropboxImports">; row: Doc<"dropboxConnections"> | null } | null =
    await ctx.runQuery(internal.dropboxImport.importForJob, { dropboxImportId });
  if (!loaded) throw new DropboxSignInError("This file is no longer being brought in.");
  if (!loaded.row) throw new DropboxSignInError("This Dropbox is no longer connected.");
  const token = await accessTokenFor(ctx, loaded.row._id);
  const response = await rpc(token, loaded.row, "files/get_temporary_link", {
    path: loaded.found.fileId,
  });
  if (response.status === 409) {
    throw new DropboxSignInError("The file is no longer in Dropbox.");
  }
  const body = (response.ok ? await response.json() : {}) as { link?: string };
  if (!body.link) {
    throw new DropboxSignInError(
      `Dropbox did not give a download link for the file (HTTP ${response.status}).`,
    );
  }
  return body.link;
}

/**
 * The toolkit finished (or gave up on) a file's job. A finished one becomes a ready
 * upload: it joins the library, its details are read, and upload automations start.
 */
export async function onDropboxJobFinished(
  ctx: MutationCtx,
  job: Doc<"jobs">,
  ok: boolean,
  error: string | null,
): Promise<void> {
  if (!job.dropboxImportId) return;
  const found = await ctx.db.get(job.dropboxImportId);
  if (!found || found.jobId !== job._id) return;
  const upload = found.uploadId ? await ctx.db.get(found.uploadId) : null;
  if (!ok || !upload) {
    await ctx.db.patch(found._id, {
      status: "failed",
      error: error ?? "The file could not be brought in.",
    });
    if (upload && upload.status === "uploading") await ctx.db.delete(upload._id);
    return;
  }
  await ctx.db.patch(found._id, { status: "done" });
  if (upload.status === "ready") return;
  await ctx.db.patch(upload._id, { status: "ready" });
  await addUploadToLibrary(ctx, { ...upload, status: "ready" });
  await ctx.scheduler.runAfter(0, internal.storage.readDetails, { uploadId: upload._id });
}

/** Every media file in the member's watched folders (or one of them), newest first. */
export async function filesIn(
  ctx: ActionCtx,
  found: Mine,
  folderId?: Id<"dropboxFolders">,
): Promise<(PickedFile & { folder: string })[]> {
  const token = await signedIn(ctx, found.row);
  const folders = folderId ? found.folders.filter((one) => one._id === folderId) : found.folders;
  const all = new Map<string, PickedFile & { folder: string }>();
  for (const folder of folders) {
    let response = await rpc(token, found.row, "files/list_folder", {
      path: requestPath(folder),
      recursive: folder.recursive !== false,
      include_deleted: false,
      limit: 2000,
    });
    for (let page = 0; page < 10 && all.size < MAX_LISTED; page++) {
      if (!response.ok) {
        throw new ConvexError({
          code: "dropbox_refused",
          message: `Dropbox did not list ${folder.path} (HTTP ${response.status}).`,
        });
      }
      const body = (await response.json()) as ListPage;
      for (const entry of body.entries ?? []) {
        const picked = pickFile(entry);
        if (picked && !all.has(picked.fileId))
          all.set(picked.fileId, { ...picked, folder: folder.path });
      }
      if (!body.has_more || !body.cursor) break;
      response = await rpc(token, found.row, "files/list_folder/continue", { cursor: body.cursor });
    }
  }
  return [...all.values()].sort((a, b) => b.modifiedAt - a.modifiedAt).slice(0, MAX_LISTED);
}

export interface DropboxPastFile {
  fileId: string;
  name: string;
  path: string;
  folder: string;
  kind: "video" | "audio" | "image";
  size: number;
  modifiedAt: number;
  brought: boolean;
}

export async function content(
  token: string,
  row: Doc<"dropboxConnections">,
  home: boolean,
  path: string,
  arg: unknown,
  body: ArrayBuffer | null,
): Promise<Response> {
  return await fetch(`${contentBase()}/2/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/octet-stream",
      "dropbox-api-arg": apiArg(arg),
      ...pathRoot(row, home),
    },
    body: body ?? new ArrayBuffer(0),
  });
}

export async function refused(response: Response, what: string): Promise<SendError> {
  const problem = await problemOf(response);
  if (problem.includes("insufficient_space")) {
    return new SendError("The Dropbox is full, so the file could not be added.");
  }
  if (problem.includes("no_write_permission")) {
    return new SendError("You cannot add files to that Dropbox folder.");
  }
  return new SendError(`Dropbox did not take ${what} (HTTP ${response.status}).`);
}

/**
 * Sends one finished file to Dropbox. A small file goes in one request; a big one in
 * 8 MiB pieces, a number of them each turn, so no single action runs long or holds much.
 */
export type LoadedSend = {
  send: Doc<"dropboxSends">;
  row: Doc<"dropboxConnections"> | null;
  storage: Doc<"toolkitConnections"> | null;
} | null;
