import { teamFolder } from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  type ActionCtx,
  internalMutation,
  internalQuery,
  mutation,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireMember } from "./lib/authz";
import { addUploadToLibrary } from "./lib/library";
import {
  folderPathOf,
  joinPath,
  type OneDriveItem,
  type PickedOneDriveFile,
  pickOneDriveFile,
} from "./lib/oneDrive";
import { enqueueJob } from "./lib/queue";
import { freeUploadKey } from "./lib/uploadKeys";
import { accessTokenFor, graphBase, OneDriveSignInError } from "./oneDrive";

/**
 * Bringing OneDrive footage in. The member's whole OneDrive is read once to list the
 * folders that hold videos, sounds or pictures; the ones they tick are watched, and what
 * is in them comes into the Library: the team's toolkit streams each file straight from
 * OneDrive into the team's folder, and it becomes an upload like any other.
 */

/** How many folders one member can watch. */
const MAX_FOLDERS = 100;
/** How many entries a scan reads at most, so a huge OneDrive still answers in time. */
const MAX_SCANNED = 40_000;
/** How many folders a scan lists, the fullest first. */
const MAX_SCAN_FOLDERS = 300;
/** How many folders one press can bring in. */
const MAX_PULL_FOLDERS = 50;
/** How many files one press brings in at most. */
const MAX_BRING = 500;

/** What Graph is asked for when listing files: only what the dashboard reads. */
export const ITEM_FIELDS =
  "id,name,size,file,folder,root,deleted,package,parentReference,lastModifiedDateTime";

export async function foldersOf(
  ctx: Pick<QueryCtx, "db">,
  connectionId: Id<"oneDriveConnections">,
) {
  return await ctx.db
    .query("oneDriveFolders")
    .withIndex("by_connection", (q) => q.eq("connectionId", connectionId))
    .take(MAX_FOLDERS);
}

/** Stops watching every folder of a OneDrive connection. */
export async function forgetFolders(ctx: MutationCtx, connectionId: Id<"oneDriveConnections">) {
  for (const one of await foldersOf(ctx, connectionId)) await ctx.db.delete(one._id);
}

export async function graph(token: string, path: string, init: RequestInit = {}) {
  return await fetch(path.startsWith("http") ? path : `${graphBase()}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
  });
}

/** Stops watching one of the caller's folders. What came in from it stays. */
export const removeFolder = mutation({
  args: { folderId: v.id("oneDriveFolders") },
  handler: async (ctx, args) => {
    const folder = await ctx.db.get(args.folderId);
    if (!folder) return;
    const { userId } = await requireMember(ctx, folder.organizationId);
    const connection = await ctx.db.get(folder.connectionId);
    if (!connection || connection.userId !== userId) {
      throw new ConvexError({ code: "forbidden", message: "That folder is someone else's." });
    }
    await ctx.db.delete(folder._id);
  },
});

export const mine = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const row = await ctx.db
      .query("oneDriveConnections")
      .withIndex("by_member", (q) =>
        q.eq("organizationId", args.organizationId).eq("userId", userId),
      )
      .unique();
    if (!row) {
      throw new ConvexError({ code: "not_connected", message: "Connect your OneDrive first." });
    }
    return { row, folders: await foldersOf(ctx, row._id) };
  },
});

type Mine = { row: Doc<"oneDriveConnections">; folders: Doc<"oneDriveFolders">[] };

async function signedIn(ctx: ActionCtx, row: Doc<"oneDriveConnections">): Promise<string> {
  try {
    return await accessTokenFor(ctx, row._id);
  } catch (error) {
    throw new ConvexError({ code: "onedrive_sign_in", message: (error as Error).message });
  }
}

export const brought = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const imports = await ctx.db
      .query("oneDriveImports")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(2000);
    const live = imports.filter((one) => one.status !== "failed");
    return {
      files: live.map((one) => `${one.itemId}:${one.contentHash}`),
      hashes: live.map((one) => one.contentHash).filter(Boolean),
    };
  },
});

export interface OneDriveMediaFolder {
  folderId: string;
  path: string;
  name: string;
  /** Videos, sounds and pictures right in this folder. */
  files: number;
  /** Of those, how many are not in the Library yet. */
  fresh: number;
  watched: boolean;
}

/**
 * Where each folder is, from the folders a listing named: Graph's change list does not
 * say where an item is, only which folder it is in, so paths are pieced together.
 */
function pathsOf(folders: Map<string, { name: string; parentId?: string; root: boolean }>) {
  const known = new Map<string, string>();
  const pathOf = (id: string, depth = 0): string => {
    const have = known.get(id);
    if (have !== undefined) return have;
    const folder = folders.get(id);
    if (!folder || folder.root || !folder.parentId || depth > 64) return "/";
    const path = joinPath(pathOf(folder.parentId, depth + 1), folder.name);
    known.set(id, path);
    return path;
  };
  return pathOf;
}

/**
 * Reads the caller's whole OneDrive and lists every folder that has videos, sounds or
 * pictures right in it, with how many and how many are new to the Library. Folders
 * already watched are marked.
 */
export const scan = action({
  args: { organizationId: v.string() },
  handler: async (ctx, args): Promise<{ folders: OneDriveMediaFolder[]; partial: boolean }> => {
    const found: Mine = await ctx.runQuery(internal.oneDriveFiles.mine, {
      organizationId: args.organizationId,
    });
    const done = await ctx.runQuery(internal.oneDriveFiles.brought, {
      organizationId: args.organizationId,
    });
    const files = new Set(done.files);
    const hashes = new Set(done.hashes);
    const token = await signedIn(ctx, found.row);
    const folders = new Map<string, { name: string; parentId?: string; root: boolean }>();
    const counts = new Map<string, { files: number; fresh: number }>();
    let read = 0;
    let partial = false;
    let next: string | undefined = `/me/drive/root/delta?$select=${ITEM_FIELDS}`;
    while (next) {
      const response = await graph(token, next);
      if (!response.ok) {
        throw new ConvexError({
          code: "onedrive_refused",
          message: `OneDrive did not list your files (HTTP ${response.status}).`,
        });
      }
      const body = (await response.json()) as {
        value?: OneDriveItem[];
        "@odata.nextLink"?: string;
      };
      for (const item of body.value ?? []) {
        if (item.id && item.folder && !item.deleted && !item.package) {
          folders.set(item.id, {
            name: item.name ?? "",
            parentId: item.parentReference?.id,
            root: Boolean(item.root),
          });
        }
        const picked = pickOneDriveFile(item);
        if (!picked) continue;
        const row = counts.get(picked.folderId) ?? { files: 0, fresh: 0 };
        row.files++;
        const isIn =
          files.has(`${picked.itemId}:${picked.contentHash}`) ||
          (picked.contentHash !== "" && hashes.has(picked.contentHash));
        if (!isIn) row.fresh++;
        counts.set(picked.folderId, row);
      }
      read += body.value?.length ?? 0;
      next = body["@odata.nextLink"];
      if (next && read >= MAX_SCANNED) {
        partial = true;
        break;
      }
    }
    const pathOf = pathsOf(folders);
    const watched = new Set(found.folders.map((one) => one.folderId));
    const listed: OneDriveMediaFolder[] = [...counts].map(([folderId, count]) => {
      const path = pathOf(folderId);
      return {
        folderId,
        path,
        name: path === "/" ? "OneDrive" : path.slice(path.lastIndexOf("/") + 1),
        ...count,
        watched: watched.has(folderId),
      };
    });
    return {
      folders: listed
        .sort((a, b) => b.files - a.files || a.path.localeCompare(b.path))
        .slice(0, MAX_SCAN_FOLDERS),
      partial,
    };
  },
});

export const saveFolder = internalMutation({
  args: { connectionId: v.id("oneDriveConnections"), folderId: v.string(), path: v.string() },
  handler: async (ctx, args) => {
    const connection = await ctx.db.get(args.connectionId);
    if (!connection) return;
    const folders = await foldersOf(ctx, connection._id);
    if (folders.some((one) => one.folderId === args.folderId)) return;
    if (folders.length >= MAX_FOLDERS) {
      throw new ConvexError({
        code: "too_many",
        message: `You can watch up to ${MAX_FOLDERS} folders. Stop watching one first.`,
      });
    }
    await ctx.db.insert("oneDriveFolders", {
      organizationId: connection.organizationId,
      connectionId: connection._id,
      folderId: args.folderId,
      path: args.path,
      addedAt: Date.now(),
    });
  },
});

/**
 * The one button: watches each ticked folder (only the files right in it, as the scan
 * counted them) and brings in what is already there and not in the Library yet.
 */
export const pullIn = action({
  args: { organizationId: v.string(), folderIds: v.array(v.string()) },
  handler: async (ctx, args): Promise<{ watching: number; started: number; more: boolean }> => {
    if (args.folderIds.length > MAX_PULL_FOLDERS) {
      throw new ConvexError({
        code: "too_many",
        message: `Pick up to ${MAX_PULL_FOLDERS} folders at a time.`,
      });
    }
    const found: Mine = await ctx.runQuery(internal.oneDriveFiles.mine, {
      organizationId: args.organizationId,
    });
    const token = await signedIn(ctx, found.row);
    let watching = 0;
    let started = 0;
    let more = false;
    for (const folderId of args.folderIds) {
      // Each folder is looked up in OneDrive again rather than taken on trust.
      const meta = await graph(
        token,
        `/me/drive/items/${encodeURIComponent(folderId)}?$select=id,name,folder,root,parentReference`,
      );
      const folder = (meta.ok ? await meta.json() : {}) as OneDriveItem;
      if (!folder.id || !folder.folder) {
        throw new ConvexError({
          code: "not_found",
          message: "One of those folders is not in your OneDrive any more.",
        });
      }
      const path = folder.root
        ? "/"
        : joinPath(folderPathOf(folder.parentReference?.path), folder.name ?? "");
      await ctx.runMutation(internal.oneDriveFiles.saveFolder, {
        connectionId: found.row._id,
        folderId: folder.id,
        path,
      });
      watching++;
      let next: string | undefined =
        `/me/drive/items/${encodeURIComponent(folder.id)}/children?$top=200&$select=${ITEM_FIELDS}`;
      for (let page = 0; page < 10 && next && !more; page++) {
        const response = await graph(token, next);
        if (!response.ok) break;
        const body = (await response.json()) as {
          value?: OneDriveItem[];
          "@odata.nextLink"?: string;
        };
        for (const item of body.value ?? []) {
          const file = pickOneDriveFile(item);
          if (!file) continue;
          if (started >= MAX_BRING) {
            more = true;
            break;
          }
          const outcome = await ctx.runMutation(internal.oneDriveFiles.startImport, {
            connectionId: found.row._id,
            file: { ...file, path: joinPath(path, file.name) },
          });
          if (outcome === "no_toolkit") {
            throw new ConvexError({
              code: "no_toolkit",
              message: "Connect your toolkit first, so there is somewhere for files to go.",
            });
          }
          if (outcome === "started") started++;
        }
        next = body["@odata.nextLink"];
      }
    }
    // From now on, new files in these folders come in by themselves.
    if (!found.row.subscriptionId) {
      await ctx.scheduler.runAfter(0, internal.oneDriveWatch.watch, {
        connectionId: found.row._id,
      });
    }
    return { watching, started, more };
  },
});

const fileValidator = v.object({
  itemId: v.string(),
  folderId: v.string(),
  path: v.string(),
  name: v.string(),
  size: v.number(),
  contentHash: v.string(),
  contentType: v.string(),
  kind: v.union(v.literal("video"), v.literal("audio"), v.literal("image")),
  modifiedAt: v.number(),
});

/** The address a job keeps for a OneDrive file. Swapped for a fresh link as it is sent. */
export function fileAddress(itemId: string): string {
  return `${graphBase()}/me/drive/items/${encodeURIComponent(itemId)}/content`;
}

type StartOutcome = "started" | "already" | "duplicate" | "no_toolkit" | "gone";

/**
 * Starts bringing one file in: records an upload that is on its way, and has the toolkit
 * stream the file from OneDrive into the team's folder. A file already in (the same file,
 * or the very same contents from another folder or teammate) is left alone; one that
 * failed is tried again; a changed file comes in as a new upload.
 */
export const startImport = internalMutation({
  args: { connectionId: v.id("oneDriveConnections"), file: fileValidator },
  handler: async (ctx, args): Promise<StartOutcome> => {
    const connection = await ctx.db.get(args.connectionId);
    if (!connection) return "gone";
    const { organizationId } = connection;
    const file: PickedOneDriveFile = args.file;
    const before = (
      await ctx.db
        .query("oneDriveImports")
        .withIndex("by_item", (q) =>
          q.eq("organizationId", organizationId).eq("itemId", file.itemId),
        )
        .order("desc")
        .take(10)
    ).find((one) => one.contentHash === file.contentHash);
    if (before && before.status !== "failed") return "already";
    const fields = {
      organizationId,
      connectionId: connection._id,
      itemId: file.itemId,
      path: file.path,
      name: file.name,
      contentHash: file.contentHash,
      size: file.size,
      modifiedAt: file.modifiedAt,
    };
    if (file.contentHash) {
      const same = (
        await ctx.db
          .query("oneDriveImports")
          .withIndex("by_hash", (q) =>
            q.eq("organizationId", organizationId).eq("contentHash", file.contentHash),
          )
          .take(10)
      ).find((one) => one.status === "done" || one.status === "importing");
      if (same) {
        const duplicate = {
          ...fields,
          status: "duplicate" as const,
          ...(same.uploadId ? { uploadId: same.uploadId } : {}),
          error: undefined,
        };
        if (before) await ctx.db.patch(before._id, duplicate);
        else await ctx.db.insert("oneDriveImports", duplicate);
        return "duplicate";
      }
    }

    const key = await freeUploadKey(ctx, organizationId, "Uploads/OneDrive/", file.name);
    const importId =
      before?._id ?? (await ctx.db.insert("oneDriveImports", { ...fields, status: "importing" }));
    const queued = await enqueueJob(ctx, {
      organizationId,
      stepId: "storage-upload-s3",
      input: {
        file_url: fileAddress(file.itemId),
        // The toolkit names files by their key in the bucket: the team's own folder.
        filename: `${teamFolder(organizationId)}${key}`,
      },
      createdBy: connection.userId,
    });
    if (!queued.ok) {
      await ctx.db.patch(importId, {
        status: "failed",
        error:
          queued.code === "no_toolkit"
            ? "Connect your toolkit first, so there is somewhere for files to go."
            : queued.message,
      });
      return "no_toolkit";
    }
    const uploadId = await ctx.db.insert("uploads", {
      organizationId,
      key,
      fileName: file.name,
      contentType: file.contentType,
      size: file.size,
      status: "uploading",
      createdBy: connection.userId,
      source: "onedrive",
    });
    await ctx.db.patch(queued.jobId, { oneDriveImportId: importId });
    await ctx.db.patch(importId, {
      status: "importing",
      uploadId,
      jobId: queued.jobId,
      error: undefined,
    });
    // Sent on separately, so bringing in several files never clashes with jobs other
    // work on the team is starting or finishing at the same moment.
    await ctx.scheduler.runAfter(0, internal.jobs.pumpTeam, { organizationId });
    return "started";
  },
});

export const importForJob = internalQuery({
  args: { oneDriveImportId: v.id("oneDriveImports") },
  handler: async (ctx, args) => {
    const found = await ctx.db.get(args.oneDriveImportId);
    if (!found) return null;
    return { found, row: await ctx.db.get(found.connectionId) };
  },
});

/**
 * The address the toolkit fetches a file from: the short-lived download link OneDrive
 * gives for it, which works without a sign-in for a little while. Asked for only as the
 * job is sent, so it is never kept.
 */
export async function downloadUrlFor(
  ctx: ActionCtx,
  oneDriveImportId: Id<"oneDriveImports">,
): Promise<string> {
  const loaded: {
    found: Doc<"oneDriveImports">;
    row: Doc<"oneDriveConnections"> | null;
  } | null = await ctx.runQuery(internal.oneDriveFiles.importForJob, { oneDriveImportId });
  if (!loaded) throw new OneDriveSignInError("This file is no longer being brought in.");
  if (!loaded.row) throw new OneDriveSignInError("This OneDrive is no longer connected.");
  const token = await accessTokenFor(ctx, loaded.row._id);
  const response = await graph(token, `/me/drive/items/${encodeURIComponent(loaded.found.itemId)}`);
  if (response.status === 404) throw new OneDriveSignInError("The file is no longer in OneDrive.");
  const item = (response.ok ? await response.json() : {}) as OneDriveItem;
  const link = item["@microsoft.graph.downloadUrl"];
  if (!link) {
    throw new OneDriveSignInError(
      `OneDrive did not give a download link for the file (HTTP ${response.status}).`,
    );
  }
  return link;
}

/**
 * The toolkit finished (or gave up on) a file's job. A finished one becomes a ready
 * upload: it joins the Library, its details are read, and upload automations start.
 */
export async function onOneDriveJobFinished(
  ctx: MutationCtx,
  job: Doc<"jobs">,
  ok: boolean,
  error: string | null,
): Promise<void> {
  if (!job.oneDriveImportId) return;
  const found = await ctx.db.get(job.oneDriveImportId);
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
