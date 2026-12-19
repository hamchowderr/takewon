import {
  baseName,
  freeName,
  isFolderKey,
  keyInsideMovedFolder,
  moveProblem,
  parentOf,
  type BrandFileKey,
  readUploadRef,
  librarySearchText,
  titleFromFileName,
  UPLOADS_FOLDER,
} from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { kitFiles, teamKitRows } from "./brandKits";
import type { Doc } from "../_generated/dataModel";
import { type ActionCtx, type MutationCtx, type QueryCtx } from "../_generated/server";
import {
  type Bucket,
  bucketOf as bucketFor,
  copyObject,
  deleteObject,
  deleteObjects,
  keyExists,
  listObjects,
  putFolder,
} from "./bucket";
import { followStartRename } from "./followRename";
import { fileDetailsValidator } from "../tables/validators";

export const VIEW_LINK_SECONDS = 60 * 60;

export const SHARE_LINK_SECONDS = 7 * 24 * 60 * 60;

// The most objects one rename, move or delete touches. A bigger folder is done in parts.
export const MAX_OBJECTS = 2000;

const AT_ONCE = 6;

const CHUNK = 200;

export const fail = (code: string, message: string) => new ConvexError({ code, message });

export async function bucketOf(ctx: ActionCtx, organizationId: string): Promise<Bucket> {
  // Side by side: each is a round trip to the backend, and the folder waits on both.
  const [, storage] = await Promise.all([
    ctx.runQuery(internal.library.storage.authorize, { organizationId, managersOnly: false }),
    ctx.runQuery(internal.library.storage.load, { organizationId }),
  ]);
  if (!storage) throw fail("no_storage", "Connect your toolkit first.");
  return await bucketFor(storage);
}

/** Runs `work` over every item, a few at a time, and returns the items that failed. */
export async function eachOf<T>(items: T[], work: (item: T) => Promise<void>): Promise<T[]> {
  const failed: T[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++];
        try {
          await work(item);
        } catch {
          failed.push(item);
        }
      }
    }),
  );
  return failed;
}

export function chunks<T>(items: T[]): T[][] {
  const parts: T[][] = [];
  for (let at = 0; at < items.length; at += CHUNK) parts.push(items.slice(at, at + CHUNK));
  return parts;
}

/**
 * A folder that only exists because of the files in it vanishes when the last one leaves.
 * This leaves an empty-folder marker behind instead, so emptying a folder keeps the folder.
 */
export async function keepFolders(config: Bucket, keys: string[]): Promise<void> {
  const parents = [...new Set(keys.map(parentOf))].filter((parent) => parent !== "");
  await eachOf(parents, async (parent) => {
    if (!(await keyExists(config, parent))) await putFolder(config, parent);
  });
}

/** Every object a file or folder key stands for. */
export async function objectsOf(config: Bucket, key: string): Promise<string[]> {
  if (!isFolderKey(key)) return [key];
  const objects = await listObjects(config, key, Math.ceil(MAX_OBJECTS / 1000) + 1);
  return objects.map((object) => object.key);
}

const fileValidator = v.object({
  key: v.string(),
  name: v.string(),
  size: v.number(),
  lastModified: v.number(),
  kind: v.union(v.literal("video"), v.literal("audio"), v.literal("image"), v.literal("other")),
  // Set when the file came in through this app, which is when its details were read.
  uploadId: v.union(v.null(), v.id("uploads")),
  details: v.union(v.null(), fileDetailsValidator),
  // For a clip an automation made for a platform: that platform, such as "TikTok".
  platform: v.union(v.null(), v.string()),
  // Set when the team's brand uses this file, so it is not deleted by mistake.
  usedAs: v.union(
    v.null(),
    v.literal("logo"),
    v.literal("music"),
    v.literal("card"),
    v.literal("intro"),
    v.literal("outro"),
  ),
});

// A file as kept for the next visit (folderListings): everything but its details.
export const keptFileValidator = v.object({
  key: v.string(),
  name: v.string(),
  size: v.number(),
  lastModified: v.number(),
  kind: fileValidator.fields.kind,
  uploadId: fileValidator.fields.uploadId,
  platform: fileValidator.fields.platform,
  usedAs: fileValidator.fields.usedAs,
});

/** One folder of the bucket: the folders and files straight inside it. */
export const listingValidator = v.object({
  bucket: v.string(),
  folders: v.array(v.object({ key: v.string(), name: v.string() })),
  files: v.array(fileValidator),
  next: v.union(v.null(), v.string()),
});

// The most files of one folder kept for the next visit. Past it, "Load more" reads the rest.
export const KEPT_FILES = 500;

/**
 * Copies every pair to its new key, moves the pointers along, then deletes the originals.
 * A pair is a file or a whole folder. Nothing is overwritten: a name already taken stops
 * the whole change before anything is copied.
 */
export async function relocate(
  ctx: ActionCtx,
  organizationId: string,
  config: Bucket,
  pairs: { from: string; to: string }[],
): Promise<{ moved: number; leftBehind: number }> {
  const copies: { from: string; to: string }[] = [];
  for (const { from, to } of pairs) {
    const problem = moveProblem(from, to);
    if (problem) throw fail("invalid_input", problem);
    if (await keyExists(config, to)) {
      throw fail("exists", `There is already something called "${baseName(to)}" there.`);
    }
    const objects = await objectsOf(config, from);
    if (objects.length === 0 || (!isFolderKey(from) && !(await keyExists(config, from)))) {
      throw fail("not_found", `"${baseName(from)}" is no longer there. Refresh the page.`);
    }
    for (const key of objects) {
      copies.push({
        from: key,
        to: isFolderKey(from) ? keyInsideMovedFolder(key, from, to) : to,
      });
    }
    if (copies.length > MAX_OBJECTS) {
      throw fail(
        "too_many",
        `That is more than ${MAX_OBJECTS} files at once. Move the folders inside it one at a time.`,
      );
    }
  }

  const etags = new Map<string, string>();
  const notCopied = await eachOf(copies, async (copy) => {
    etags.set(copy.to, await copyObject(config, copy.from, copy.to));
  });
  if (notCopied.length > 0) {
    // Put things back as they were: the originals are untouched, so only copies go.
    await eachOf([...etags.keys()], (key) => deleteObject(config, key));
    throw fail("storage", "Your storage would not copy every file, so nothing was changed.");
  }

  const moves = copies.map((copy) => ({ ...copy, etag: etags.get(copy.to) ?? "" }));
  for (const part of chunks(moves)) {
    await ctx.runMutation(internal.library.fileRecords.followRecords, {
      organizationId,
      moves: part,
    });
  }
  await ctx.runMutation(internal.library.fileRecords.followLinks, {
    organizationId,
    moves: moves.map(({ from, to }) => ({ from, to })),
    folders: pairs.filter(({ from }) => isFolderKey(from)),
  });

  const leftBehind = await eachOf(copies, (copy) => deleteObject(config, copy.from));
  await keepFolders(
    config,
    pairs.map(({ from }) => from),
  );
  return { moved: copies.length, leftBehind: leftBehind.length };
}

export const relocated = v.object({ moved: v.number(), leftBehind: v.number() });

// Internal: only reachable from the actions above.

// The most files one visit to a folder sends to the toolkit; the rest go on the next visit.
export const READ_PER_VISIT = 25;

// A file the toolkit could not read is tried again after this long.
export const READ_AGAIN_AFTER_MS = 60 * 60 * 1000;

/** The upload ids the team's brand kits point at: its own and its clients'. */
export async function brandUploads(
  ctx: QueryCtx,
  organizationId: string,
): Promise<Map<string, BrandFileKey>> {
  const used = new Map<string, BrandFileKey>();
  const add = (value: string | undefined, as: BrandFileKey) => {
    const id = readUploadRef(value);
    if (id && !used.has(id)) used.set(id, as);
  };
  // The team's kit, its clients' and its people's.
  for (const row of await teamKitRows(ctx, organizationId)) {
    for (const { value, as } of kitFiles(row.kit)) add(value, as);
  }
  return used;
}

/**
 * Moves the records that name a file by its key: the upload (so "upload:<id>" pointers in
 * the brand, the music library and step settings keep working without being touched) and
 * what each watched folder has already seen (so a renamed file does not start a second
 * run). `to` is null for a deleted file, which drops its records.
 */
export async function followUploadRename(
  ctx: MutationCtx,
  upload: Doc<"uploads">,
  fileName: string,
) {
  const item = await ctx.db
    .query("libraryItems")
    .withIndex("by_upload", (q) => q.eq("uploadId", upload._id))
    .first();
  if (!item || item.title !== titleFromFileName(upload.fileName)) return;
  const title = titleFromFileName(fileName);
  await ctx.db.patch(item._id, { title, searchText: librarySearchText({ ...item, title }) });
  await followStartRename(ctx, item, item.title, title);
}

// How far back links are followed. Older jobs keep the link they finished with.
export const RECENT_JOBS = 300;

export const RECENT_RUNS = 200;

export const RECENT_STEPS = 2000;

export const RECENT_REVIEWS = 100;

/** The folder an upload kept under "uploads/" belongs in now. */
function newUploadsFolder(key: string): string {
  const service = key.split("/")[1];
  return ["Dropbox", "Zoom", "Google Meet", "Microsoft Teams"].includes(service)
    ? `${UPLOADS_FOLDER}${service}/`
    : UPLOADS_FOLDER;
}

export async function tidyOldUploads(ctx: ActionCtx, organizationId: string, config: Bucket) {
  const old = (await listObjects(config, OLD_UPLOADS, 5)).map((object) => object.key);
  const files = old.filter((key) => !isFolderKey(key));
  if (files.length > 0) {
    const taken = new Set(
      (await listObjects(config, UPLOADS_FOLDER, 5)).map((object) => object.key),
    );
    const pairs = files.map((from) => {
      const folder = newUploadsFolder(from);
      const to = `${folder}${freeName(baseName(from), (name) => taken.has(`${folder}${name}`))}`;
      taken.add(to);
      return { from, to };
    });
    for (const part of chunks(pairs)) {
      try {
        await relocate(ctx, organizationId, config, part);
      } catch {
        // Left where it was; the next settle tries again.
        return;
      }
    }
  }
  // What is left are the empty folders that held them.
  await deleteObjects(
    config,
    (await listObjects(config, OLD_UPLOADS, 5))
      .map((object) => object.key)
      .filter((key) => isFolderKey(key)),
  );
}

/** Where uploads went before they kept their own names. */
const OLD_UPLOADS = "uploads/";

/** Where a finished run's files are kept in the team's folder. */
export const FINISHED_FOLDER = "Finished/";

/** "clip.mp4" gives ".mp4"; a name without one gives "". */
export function endingOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

/** The creator a step of the run names, such as on Hook And Ending Variants. */
export function creatorOf(run: Doc<"runs">): string | null {
  for (const node of run.nodes) {
    const creator = (node.input as Record<string, unknown> | undefined)?.creator;
    if (typeof creator === "string" && creator.trim()) return creator.trim();
  }
  return null;
}
