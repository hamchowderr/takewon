import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
  action,
  type ActionCtx,
  internalMutation,
  internalQuery,
  mutation,
} from "../_generated/server";
import { requireMember } from "../lib/teamAuthz";
import { requireConnection } from "../lib/connections";

import {
  folderPathOf,
  joinPath,
  type OneDriveItem,
  type PickedOneDriveFile,
  pickOneDriveFile,
} from "../lib/oneDrive";
import { startCloudImport } from "../lib/cloudImport";
import {
  libraryCheck,
  mediaFolders,
  newTally,
  type OneDriveMediaFolder,
  type ScanTally,
  tallyItems,
} from "../lib/oneDriveScan";
import { MAX_FOLDERS, foldersOf } from "../lib/oneDriveFolders";
import { accessTokenFor, graphBase, OneDriveSignInError } from "./oneDrive";

/**
 * Bringing OneDrive footage in. The member's whole OneDrive is read once to list the
 * folders that hold videos, sounds or pictures; the ones they tick are watched, and what
 * is in them comes into the Library: the team's toolkit streams each file straight from
 * OneDrive into the team's folder, and it becomes an upload like any other.
 */

/** How many entries a scan reads at most, so a huge OneDrive still answers in time. */
const MAX_SCANNED = 40_000;
/** How many folders one press can bring in. */
const MAX_PULL_FOLDERS = 50;
/** How many files one press brings in at most. */
const MAX_BRING = 500;

/** What Graph is asked for when listing files: only what the dashboard reads. */
export const ITEM_FIELDS =
  "id,name,size,file,folder,root,deleted,package,parentReference,lastModifiedDateTime";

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
    const row = await requireConnection(ctx, "oneDriveConnections", args.organizationId);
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

type ListingPage = { value?: OneDriveItem[]; "@odata.nextLink"?: string };

/** One page of a Graph listing, or the HTTP status Graph refused it with. */
async function readPage(token: string, path: string): Promise<ListingPage | number> {
  const response = await graph(token, path);
  if (!response.ok) return response.status;
  return (await response.json()) as ListingPage;
}

/**
 * Reads the whole OneDrive into the tally, up to MAX_SCANNED entries. Says whether it
 * stopped before the end.
 */
async function readWholeDrive(
  token: string,
  tally: ScanTally,
  inLibrary: (file: PickedOneDriveFile) => boolean,
): Promise<boolean> {
  let read = 0;
  let next: string | undefined = `/me/drive/root/delta?$select=${ITEM_FIELDS}`;
  while (next) {
    const body = await readPage(token, next);
    if (typeof body === "number") {
      throw new ConvexError({
        code: "onedrive_refused",
        message: `OneDrive did not list your files (HTTP ${body}).`,
      });
    }
    tallyItems(tally, body.value ?? [], inLibrary);
    read += body.value?.length ?? 0;
    next = body["@odata.nextLink"];
    if (next && read >= MAX_SCANNED) return true;
  }
  return false;
}

/**
 * Reads the caller's whole OneDrive and lists every folder that has videos, sounds or
 * pictures right in it, with how many and how many are new to the Library. Folders
 * already watched are marked.
 */
export const scan = action({
  args: { organizationId: v.string() },
  handler: async (ctx, args): Promise<{ folders: OneDriveMediaFolder[]; partial: boolean }> => {
    const found: Mine = await ctx.runQuery(internal.integrations.oneDriveFiles.mine, {
      organizationId: args.organizationId,
    });
    const done = await ctx.runQuery(internal.integrations.oneDriveFiles.brought, {
      organizationId: args.organizationId,
    });
    const token = await signedIn(ctx, found.row);
    const tally = newTally();
    const partial = await readWholeDrive(token, tally, libraryCheck(done));
    const watched = found.folders.map((one) => one.folderId);
    return { folders: mediaFolders(tally, watched), partial };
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

/** A press of the button as it goes: where files go and how many have started. */
type Bringing = {
  ctx: ActionCtx;
  token: string;
  connectionId: Id<"oneDriveConnections">;
  started: number;
  /** Set once MAX_BRING files have started and more were left. */
  more: boolean;
};

/**
 * Looks a ticked folder up in OneDrive again, rather than taking it on trust, and
 * watches it. Returns its id and path.
 */
async function watchFolder(
  bringing: Bringing,
  folderId: string,
): Promise<{ id: string; path: string }> {
  const meta = await graph(
    bringing.token,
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
  await bringing.ctx.runMutation(internal.integrations.oneDriveFiles.saveFolder, {
    connectionId: bringing.connectionId,
    folderId: folder.id,
    path,
  });
  return { id: folder.id, path };
}

/** Starts bringing one file in. False once MAX_BRING files have started. */
async function bringFile(
  bringing: Bringing,
  file: PickedOneDriveFile,
  folderPath: string,
): Promise<boolean> {
  if (bringing.started >= MAX_BRING) {
    bringing.more = true;
    return false;
  }
  const outcome = await bringing.ctx.runMutation(internal.integrations.oneDriveFiles.startImport, {
    connectionId: bringing.connectionId,
    file: { ...file, path: joinPath(folderPath, file.name) },
  });
  if (outcome === "no_toolkit") {
    throw new ConvexError({
      code: "no_toolkit",
      message: "Connect your toolkit first, so there is somewhere for files to go.",
    });
  }
  if (outcome === "started") bringing.started++;
  return true;
}

/** Brings in the files right in a folder, up to 10 pages of them. */
async function bringFolder(bringing: Bringing, folder: { id: string; path: string }) {
  let next: string | undefined =
    `/me/drive/items/${encodeURIComponent(folder.id)}/children?$top=200&$select=${ITEM_FIELDS}`;
  for (let page = 0; page < 10 && next && !bringing.more; page++) {
    const body = await readPage(bringing.token, next);
    if (typeof body === "number") return;
    for (const item of body.value ?? []) {
      const file = pickOneDriveFile(item);
      if (file && !(await bringFile(bringing, file, folder.path))) break;
    }
    next = body["@odata.nextLink"];
  }
}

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
    const found: Mine = await ctx.runQuery(internal.integrations.oneDriveFiles.mine, {
      organizationId: args.organizationId,
    });
    const bringing: Bringing = {
      ctx,
      token: await signedIn(ctx, found.row),
      connectionId: found.row._id,
      started: 0,
      more: false,
    };
    for (const folderId of args.folderIds) {
      await bringFolder(bringing, await watchFolder(bringing, folderId));
    }
    // From now on, new files in these folders come in by themselves.
    if (!found.row.subscriptionId) {
      await ctx.scheduler.runAfter(0, internal.integrations.oneDriveWatch.watch, {
        connectionId: found.row._id,
      });
    }
    return { watching: args.folderIds.length, started: bringing.started, more: bringing.more };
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
    return await startCloudImport(ctx, {
      table: "oneDriveImports",
      before,
      fields: {
        organizationId,
        connectionId: connection._id,
        itemId: file.itemId,
        path: file.path,
        name: file.name,
        contentHash: file.contentHash,
        size: file.size,
        modifiedAt: file.modifiedAt,
      },
      contentType: file.contentType,
      fileUrl: fileAddress(file.itemId),
      createdBy: connection.userId,
    });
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
  } | null = await ctx.runQuery(internal.integrations.oneDriveFiles.importForJob, {
    oneDriveImportId,
  });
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
