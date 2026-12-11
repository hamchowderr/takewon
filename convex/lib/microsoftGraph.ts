import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { type ActionCtx, type MutationCtx, type QueryCtx } from "../_generated/server";
import { decryptSecret, encryptSecret } from "./crypto";
import { addUploadToLibrary } from "./library";
import { type DriveItem, looksLikeTeamsRecording, pickRecording, sharedFileOf } from "./microsoft";

/**
 * Teams meetings, brought in by themselves. Teams saves the recording of a meeting to the
 * organizer's OneDrive, in its Recordings folder. The dashboard has ONE Microsoft app
 * (an Entra app registration, MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET), set up
 * once by whoever runs it. Each member who organizes meetings connects their own
 * Microsoft 365 account from Settings. The dashboard then asks Microsoft to tell it when
 * files in their OneDrive change; when a new recording is there, the team's toolkit
 * streams it straight from OneDrive into the team's folder, and it becomes an upload like
 * any other. A check every 15 minutes catches anything a notice missed.
 */

/** A Microsoft sign-in started from Settings must come back within this long. */
export const START_TTL_MS = 15 * 60 * 1000;

/** An access token with less than this left is renewed before it is used. */
const RENEW_MS = 5 * 60 * 1000;

/** How far back "Bring in a past recording" looks. */
const PAST_DAYS = 30;

/** New recordings are looked for this far before the account was connected. */
export const GRACE_MS = 10 * 60 * 1000;

/** What the dashboard asks Microsoft for: who you are, and reading your files. */
export const MICROSOFT_SCOPES = ["offline_access", "User.Read", "Files.Read"];

/** Asked for too once a member switches on recordings shared with them. */
export const SHARED_SCOPE = "Files.Read.All";

/**
 * Asked for too once a member adds a Teams channel: listing their teams and channels, and
 * reading the channel's files in SharePoint, where Teams saves channel meeting recordings.
 */
export const CHANNEL_SCOPES = ["Team.ReadBasic.All", "Channel.ReadBasic.All", "Files.Read.All"];

/** What a search for shared recordings looks for: Teams names each "… Meeting Recording". */
const SHARED_SEARCH = "Recording";

/** At most this many shared files are looked at closely on each check. */
const SHARED_LOOKUPS = 25;

/** What a sign-in asks for, from what the member allowed: shared files, Teams channels. */
export function scopesFor(granted: { shared?: boolean; channels?: boolean }): string {
  const scopes = new Set([
    ...MICROSOFT_SCOPES,
    ...(granted.shared ? [SHARED_SCOPE] : []),
    ...(granted.channels ? CHANNEL_SCOPES : []),
  ]);
  return [...scopes].join(" ");
}

/** Where a file is in Microsoft Graph: in the member's own OneDrive, or a shared one. */
function itemPath(itemId: string, driveId?: string): string {
  return driveId
    ? `/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}`
    : `/me/drive/items/${encodeURIComponent(itemId)}`;
}

/** How a recording is told apart from others: its file, and the OneDrive it is in. */
export function itemKey(itemId: string, driveId?: string): string {
  return `${driveId ?? ""}:${itemId}`;
}

export function loginBase(): string {
  return (process.env.MICROSOFT_LOGIN_URL ?? "https://login.microsoftonline.com/common").replace(
    /\/+$/,
    "",
  );
}

export function graphBase(): string {
  return (process.env.MICROSOFT_GRAPH_URL ?? "https://graph.microsoft.com/v1.0").replace(
    /\/+$/,
    "",
  );
}

function site(): string {
  return (process.env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "");
}

/** Where Microsoft sends people back to after they sign in. */
export function redirectUri(): string {
  return `${site()}/microsoft/callback`;
}

/** Where Microsoft sends its change notices. */
export function eventsUrl(): string {
  return `${site()}/microsoft/events`;
}

/** Whether this dashboard has a Microsoft app set up. */
export function ready(): boolean {
  return Boolean(process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET);
}

/** Back to Settings, saying how the Microsoft sign-in went. */
export function settingsUrl(result: string): string {
  const base = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
  return `${base}/settings/integrations/microsoft?microsoft=${encodeURIComponent(result)}`;
}

export function randomText(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function findMine(ctx: MutationCtx, organizationId: string, userId: string) {
  return await ctx.db
    .query("microsoftConnections")
    .withIndex("by_member", (q) => q.eq("organizationId", organizationId).eq("userId", userId))
    .unique();
}

/** Stops watching every Teams channel a Microsoft account was watching. */
export async function forgetChannels(ctx: MutationCtx, connectionId: Id<"microsoftConnections">) {
  const rows = await ctx.db
    .query("microsoftChannels")
    .withIndex("by_connection", (q) => q.eq("connectionId", connectionId))
    .take(100);
  for (const one of rows) await ctx.db.delete(one._id);
}

interface MicrosoftTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

/** Trades a code or a refresh token for new tokens. Null when Microsoft refuses. */
export async function tokens(
  form: Record<string, string>,
  granted: { shared?: boolean; channels?: boolean } = {},
): Promise<MicrosoftTokens | null> {
  const response = await fetch(`${loginBase()}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.MICROSOFT_CLIENT_ID ?? "",
      client_secret: process.env.MICROSOFT_CLIENT_SECRET ?? "",
      scope: scopesFor(granted),
      ...form,
    }).toString(),
  });
  const token = (response.ok ? await response.json() : {}) as Partial<MicrosoftTokens>;
  if (!token.access_token || !token.refresh_token) return null;
  return token as MicrosoftTokens;
}

export class MicrosoftSignInError extends Error {}

/**
 * A working access token for a connected Microsoft account, renewed when it runs low.
 * Microsoft may hand out a new refresh token each time, so the new one is kept.
 */
export async function accessTokenFor(
  ctx: ActionCtx,
  connectionId: Id<"microsoftConnections">,
): Promise<string> {
  const row: Doc<"microsoftConnections"> | null = await ctx.runQuery(
    internal.microsoftLink.connection,
    { connectionId },
  );
  if (!row) throw new MicrosoftSignInError("This Microsoft account is no longer connected.");
  if (row.expiresAt - Date.now() > RENEW_MS) return await decryptSecret(row.accessTokenCipher);
  const token = await tokens(
    { grant_type: "refresh_token", refresh_token: await decryptSecret(row.refreshTokenCipher) },
    { shared: row.sharedGranted, channels: row.channelsGranted },
  );
  if (!token) {
    await ctx.runMutation(internal.microsoftLink.patchConnection, {
      connectionId,
      fields: { needsReconnect: true },
    });
    throw new MicrosoftSignInError(
      "Microsoft no longer accepts this account's sign-in. Connect it again in Settings.",
    );
  }
  await ctx.runMutation(internal.microsoftLink.patchConnection, {
    connectionId,
    fields: {
      accessTokenCipher: await encryptSecret(token.access_token),
      refreshTokenCipher: await encryptSecret(token.refresh_token),
      expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000,
    },
  });
  return token.access_token;
}

export async function graph(
  token: string,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  return await fetch(`${graphBase()}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
  });
}

/**
 * The OneDrive folder Teams saves recordings to. Microsoft names it as a special folder
 * on work and school accounts; otherwise it is the "Recordings" folder at the top of the
 * OneDrive. Null until Teams has saved a first recording.
 */
async function recordingsFolder(token: string): Promise<string | null> {
  for (const path of ["/me/drive/special/recordings", "/me/drive/root:/Recordings"]) {
    const response = await graph(token, path);
    if (!response.ok) continue;
    const folder = (await response.json()) as DriveItem;
    if (folder.id && folder.folder) return folder.id;
  }
  return null;
}

/** The files in the Recordings folder, newest first. Null when there is no folder yet. */
export async function recordingsIn(
  ctx: ActionCtx,
  row: Doc<"microsoftConnections">,
  token: string,
): Promise<DriveItem[] | null> {
  let folderId = row.recordingsFolderId ?? null;
  if (!folderId) {
    folderId = await recordingsFolder(token);
    if (!folderId) return null;
    await ctx.runMutation(internal.microsoftLink.patchConnection, {
      connectionId: row._id,
      fields: { recordingsFolderId: folderId },
    });
  }
  const items: DriveItem[] = [];
  let next: string | null =
    `/me/drive/items/${encodeURIComponent(folderId)}/children?$top=200` +
    "&$select=id,name,size,createdDateTime,lastModifiedDateTime,file,folder,video";
  for (let page = 0; next && page < 5; page++) {
    const response = await graph(token, next);
    if (response.status === 404) {
      // The folder was moved or removed: look for it again next time.
      await ctx.runMutation(internal.microsoftLink.patchConnection, {
        connectionId: row._id,
        fields: { recordingsFolderId: undefined },
      });
      return null;
    }
    if (!response.ok) {
      throw new ConvexError({
        code: "microsoft_refused",
        message: `Microsoft did not list your recordings (HTTP ${response.status}).`,
      });
    }
    const body = (await response.json()) as {
      value?: DriveItem[];
      "@odata.nextLink"?: string;
    };
    items.push(...(body.value ?? []));
    next = nextPage(body["@odata.nextLink"]);
  }
  return items.sort(
    (a, b) => Date.parse(b.createdDateTime ?? "") - Date.parse(a.createdDateTime ?? ""),
  );
}

/** The path of the next page Microsoft names, kept to Graph itself. */
function nextPage(link: string | undefined): string | null {
  if (!link) return null;
  const next = link.slice(link.indexOf(graphBase()) === 0 ? graphBase().length : 0);
  return next.startsWith("/") ? next : null;
}

type SharedRecording = { item: DriveItem; driveId: string };

/**
 * Teams recordings in other people's OneDrives that were shared with the member: Teams
 * shares the recording of a meeting with the people in it. Microsoft's search of the
 * member's OneDrive also finds files shared with them; only ones named the way Teams
 * names a recording are looked at, and each is read from its own OneDrive.
 */
export async function sharedRecordingsIn(token: string): Promise<SharedRecording[]> {
  const found = new Map<string, { driveId: string; itemId: string }>();
  let next: string | null = `/me/drive/search(q='${encodeURIComponent(SHARED_SEARCH)}')?$top=100`;
  for (let page = 0; next && page < 3; page++) {
    const response = await graph(token, next);
    if (!response.ok) {
      throw new ConvexError({
        code: "microsoft_refused",
        message: `Microsoft did not list recordings shared with you (HTTP ${response.status}).`,
      });
    }
    const body = (await response.json()) as {
      value?: DriveItem[];
      "@odata.nextLink"?: string;
    };
    for (const hit of body.value ?? []) {
      const shared = sharedFileOf(hit);
      if (!shared) continue;
      const name = hit.name ?? hit.remoteItem?.name ?? "";
      if (name && !looksLikeTeamsRecording(name)) continue;
      found.set(itemKey(shared.itemId, shared.driveId), shared);
    }
    next = nextPage(body["@odata.nextLink"]);
  }
  const recordings: SharedRecording[] = [];
  for (const shared of [...found.values()].slice(0, SHARED_LOOKUPS)) {
    const response = await graph(
      token,
      `${itemPath(shared.itemId, shared.driveId)}` +
        "?$select=id,name,size,createdDateTime,lastModifiedDateTime,file,folder,video",
    );
    if (!response.ok) continue;
    const item = (await response.json()) as DriveItem;
    if (!item.name || !looksLikeTeamsRecording(item.name)) continue;
    recordings.push({ item, driveId: shared.driveId });
  }
  return recordings.sort(
    (a, b) => Date.parse(b.item.createdDateTime ?? "") - Date.parse(a.item.createdDateTime ?? ""),
  );
}

// Teams channels.

/**
 * The recordings of a channel's meetings. Teams saves them in the channel's files, in a
 * Recordings folder it makes on the first recorded meeting. Null when there is none yet.
 */
export async function channelRecordingsIn(
  token: string,
  channel: Doc<"microsoftChannels">,
): Promise<DriveItem[] | null> {
  const items: DriveItem[] = [];
  let next: string | null =
    `${itemPath(channel.folderId, channel.driveId)}:/Recordings:/children?$top=200` +
    "&$select=id,name,size,createdDateTime,lastModifiedDateTime,file,folder,video";
  for (let page = 0; next && page < 5; page++) {
    const response = await graph(token, next);
    if (response.status === 404) return page === 0 ? null : items;
    if (!response.ok) return null;
    const body = (await response.json()) as {
      value?: DriveItem[];
      "@odata.nextLink"?: string;
    };
    items.push(...(body.value ?? []));
    next = nextPage(body["@odata.nextLink"]);
  }
  return items;
}

/** The caller's own Microsoft account on a team, for the channel actions. */
export async function mineFor(ctx: ActionCtx, organizationId: string) {
  const { row } = await ctx.runQuery(internal.microsoftLink.mine, { organizationId });
  if (!row.channelsGranted) {
    throw new ConvexError({
      code: "needs_permission",
      message: "Microsoft needs to allow reading your Teams channels first.",
    });
  }
  return row;
}

export type EventAnswer = { status: number };

// Bringing a recording in.

export const recordingValidator = v.object({
  itemId: v.string(),
  driveId: v.optional(v.string()),
  topic: v.string(),
  startTime: v.number(),
  extension: v.literal("mp4"),
  contentType: v.string(),
  size: v.number(),
  minutes: v.union(v.number(), v.null()),
});

export type StartOutcome = "started" | "already" | "duplicate" | "no_toolkit" | "gone";

/** The address the job keeps for a recording. Swapped for a fresh link as it is sent. */
export function contentUrl(itemId: string, driveId?: string): string {
  return `${graphBase()}${itemPath(itemId, driveId)}/content`;
}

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

/**
 * The address the toolkit fetches a recording from: a short-lived link OneDrive makes
 * for the file, asked for only as the job is sent, so no sign-in is ever kept with it.
 */
export async function downloadUrlFor(
  ctx: ActionCtx,
  microsoftImportId: Id<"microsoftImports">,
): Promise<string> {
  const found: Doc<"microsoftImports"> | null = await ctx.runQuery(
    internal.microsoftImport.importForJob,
    { microsoftImportId },
  );
  if (!found) throw new MicrosoftSignInError("This recording is no longer being brought in.");
  const token = await accessTokenFor(ctx, found.connectionId);
  const response = await graph(token, itemPath(found.itemId, found.driveId));
  if (response.status === 404 || (found.driveId && response.status === 403)) {
    throw new MicrosoftSignInError(
      found.driveId
        ? "The recording is no longer shared with you."
        : "The recording is no longer in OneDrive.",
    );
  }
  const item = (response.ok ? await response.json() : {}) as DriveItem;
  const link = item["@microsoft.graph.downloadUrl"];
  if (!link) {
    throw new MicrosoftSignInError(
      `OneDrive did not give a download link for the recording (HTTP ${response.status}).`,
    );
  }
  return link;
}

/**
 * The toolkit finished (or gave up on) a recording's job. A finished one becomes a ready
 * upload: it joins the library, its details are read, and upload automations start.
 */
export async function onMicrosoftJobFinished(
  ctx: MutationCtx,
  job: Doc<"jobs">,
  ok: boolean,
  error: string | null,
): Promise<void> {
  if (!job.microsoftImportId) return;
  const found = await ctx.db.get(job.microsoftImportId);
  if (!found || found.jobId !== job._id) return;
  const upload = found.uploadId ? await ctx.db.get(found.uploadId) : null;
  if (!ok || !upload) {
    await ctx.db.patch(found._id, {
      status: "failed",
      error: error ?? "The recording could not be brought in.",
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

export type Mine = { row: Doc<"microsoftConnections">; brought: string[] };

/** The caller's Teams recordings from the last 30 days, newest first. */
export async function pastRecordingsOf(ctx: ActionCtx, found: Mine) {
  let token: string;
  try {
    token = await accessTokenFor(ctx, found.row._id);
  } catch (error) {
    throw new ConvexError({ code: "microsoft_sign_in", message: (error as Error).message });
  }
  let items: DriveItem[] | null;
  try {
    items = await recordingsIn(ctx, found.row, token);
  } catch (error) {
    if (error instanceof ConvexError) throw error;
    throw new ConvexError({
      code: "unreachable",
      message: "Microsoft could not be reached. Try again.",
    });
  }
  let shared: SharedRecording[] = [];
  if (found.row.includeShared && found.row.sharedGranted) {
    try {
      shared = await sharedRecordingsIn(token);
    } catch (error) {
      if (error instanceof ConvexError) throw error;
      throw new ConvexError({
        code: "unreachable",
        message: "Microsoft could not be reached. Try again.",
      });
    }
  }
  const since = Date.now() - PAST_DAYS * 24 * 60 * 60 * 1000;
  const all: { item: DriveItem; driveId?: string }[] = [
    ...(items ?? []).map((item) => ({ item })),
    ...shared,
  ];
  return all
    .filter(({ item }) => Date.parse(item.createdDateTime ?? "") >= since)
    .map(({ item, driveId }) => pickRecording(item, Date.now(), driveId))
    .filter((one) => one !== null)
    .sort((a, b) => b.startTime - a.startTime);
}

export interface PastRecording {
  itemId: string;
  // Set for a recording of someone else's meeting, shared with the caller.
  driveId?: string;
  shared: boolean;
  topic: string;
  startTime: number;
  minutes: number | null;
  size: number;
  brought: boolean;
}
