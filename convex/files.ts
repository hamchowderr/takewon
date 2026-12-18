// The Files page: everything in the team's folder of the bucket, read as folders and files.
// Keys here are written from inside the team's folder (see lib/bucket.ts), so "" is the
// top of the team's storage and no team can name another team's files.
//
// A bucket has no folders and no rename. A folder is every key that starts with its
// prefix, an empty folder is a zero-byte object whose key ends in a slash, and a rename or
// move is a copy to the new key followed by deleting the old one. Whatever pointed at the
// old key (an upload record, a step's outputs, a watched folder) is moved along between
// the copy and the delete, so a pointer never names a file that is not there.

import {
  baseName,
  fileFamily,
  freeName,
  keyOfUrl,
  movedKey,
  nameProblem,
  readFileDetails,
  type BrandFileKey,
  renamedKey,
  type PartsPlan,
  TEAM_FOLDERS,
  platformFolder,
} from "@takewon/automation-core";
import { callStep, getStep } from "@takewon/step-catalog";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import { backgroundPool } from "./lib/pools";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalAction, query } from "./_generated/server";
import { requireMember } from "./lib/teamAuthz";
import {
  type Bucket,
  bucketOf as bucketFor,
  copyObject,
  putText,
  deleteObject,
  keyExists,
  listFolder,
  listObjects,
  presign,
  putFolder,
} from "./lib/bucket";
import { AD_FILES_NAME, type AdFile, adFilesCsv, adFolder, takeFolder } from "./lib/adFiles";
import { copiedBefore } from "./lib/keptCopies";
import { checkUploadSize, prepareSend, sendPlanValidator } from "./storage";
import {
  FINISHED_FOLDER,
  KEPT_FILES,
  MAX_OBJECTS,
  SHARE_LINK_SECONDS,
  VIEW_LINK_SECONDS,
  bucketOf,
  chunks,
  eachOf,
  endingOf,
  fail,
  keepFolders,
  listingValidator,
  objectsOf,
  relocate,
  relocated,
  tidyOldUploads,
} from "./lib/teamFiles";

export const list = action({
  args: { organizationId: v.string(), prefix: v.string(), token: v.optional(v.string()) },
  returns: listingValidator,
  handler: async (ctx, args): Promise<Infer<typeof listingValidator>> => {
    const config = await bucketOf(ctx, args.organizationId);
    let page;
    try {
      page = await listFolder(config, args.prefix, args.token);
    } catch {
      throw fail(
        "storage",
        "Your files could not be read. Check the toolkit connection in Settings.",
      );
    }
    // The empty object that marks a folder is the folder itself, not a file inside it.
    const objects = page.objects.filter((object) => object.key !== args.prefix);
    const toRead = objects
      .filter((object) => object.size > 0 && fileFamily(object.key) !== "other")
      .map(({ key, etag }) => ({ key, etag }));
    // The three lookups do not depend on each other, so they run side by side. A file that
    // came through this app is skipped by claimOutside, which checks uploads itself.
    const [known, outside, platforms]: [
      Record<
        string,
        {
          uploadId: Id<"uploads">;
          details: Doc<"uploads">["details"] | null;
          usedAs: BrandFileKey | null;
        }
      >,
      {
        details: Record<string, Doc<"uploads">["details"]>;
        fresh: { key: string; etag: string }[];
      },
      Record<string, string>,
    ] = await Promise.all([
      ctx.runQuery(internal.fileRecords.uploadsAt, {
        organizationId: args.organizationId,
        keys: objects.map((object) => object.key),
      }),
      // A file that did not come through this app has not been read yet. Hand back what an
      // earlier visit read, and have the toolkit read the rest; they show up as they finish.
      ctx.runMutation(internal.filesOutside.claimOutside, {
        organizationId: args.organizationId,
        files: toRead,
      }),
      ctx.runQuery(internal.fileRecords.platformsAt, {
        organizationId: args.organizationId,
        keys: objects.filter((object) => fileFamily(object.key) === "video").map((o) => o.key),
      }),
    ]);
    if (outside.fresh.length > 0) {
      await backgroundPool.enqueueActionBatch(
        ctx,
        internal.files.readOutside,
        outside.fresh.map((file) => ({ organizationId: args.organizationId, ...file })),
      );
    }
    const listing = {
      bucket: config.bucket,
      folders: page.folders.map((key) => ({ key, name: baseName(key) })),
      files: objects.map((object) => ({
        key: object.key,
        name: baseName(object.key),
        size: object.size,
        lastModified: object.lastModified,
        kind: fileFamily(object.key),
        uploadId: known[object.key]?.uploadId ?? null,
        details: known[object.key]?.details ?? outside.details[object.key] ?? null,
        platform: platforms[object.key] ?? null,
        usedAs: known[object.key]?.usedAs ?? null,
      })),
      next: page.next,
    };
    // The first page is kept, so the next visit shows it at once (savedListing).
    if (!args.token) {
      await ctx.runMutation(internal.filesOutside.keepListing, {
        organizationId: args.organizationId,
        prefix: args.prefix,
        folders: listing.folders,
        files: listing.files.slice(0, KEPT_FILES).map(({ details: _details, ...file }) => file),
        next: listing.next,
      });
    }
    return listing;
  },
});

/**
 * The folder as it was last read, for showing at once while it is read again. Null for a
 * folder not opened before. Files come without their details; the page adds them from the
 * team's uploads and detailsIn, which are live anyway.
 */
export const savedListing = query({
  args: { organizationId: v.string(), prefix: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const row = await ctx.db
      .query("folderListings")
      .withIndex("by_organization_and_prefix", (q) =>
        q.eq("organizationId", args.organizationId).eq("prefix", args.prefix),
      )
      .unique();
    if (!row) return null;
    return {
      folders: row.folders,
      files: row.files.map((file) => ({ ...file, details: null })),
      next: row.next,
      readAt: row.readAt,
    };
  },
});

/** Only the folders inside a folder, for choosing where to move something. */
export const folders = action({
  args: { organizationId: v.string(), prefix: v.string() },
  returns: v.array(v.object({ key: v.string(), name: v.string() })),
  handler: async (ctx, args) => {
    const config = await bucketOf(ctx, args.organizationId);
    const found: string[] = [];
    let token: string | undefined;
    for (let page = 0; page < 5; page++) {
      const listing = await listFolder(config, args.prefix, token);
      found.push(...listing.folders);
      if (!listing.next) break;
      token = listing.next;
    }
    return found.map((key) => ({ key, name: baseName(key) }));
  },
});

/** Makes an empty folder inside `prefix`. */
export const createFolder = action({
  args: { organizationId: v.string(), prefix: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const config = await bucketOf(ctx, args.organizationId);
    const problem = nameProblem(args.name);
    if (problem) throw fail("invalid_input", problem);
    const key = `${args.prefix}${args.name.trim()}/`;
    if (await keyExists(config, key)) {
      throw fail("exists", `There is already a folder called "${args.name.trim()}" here.`);
    }
    await putFolder(config, key);
    return key;
  },
});

/** A link to one file: to play it here (an hour), to download it, or to share (seven days). */
export const linkFor = action({
  args: {
    organizationId: v.string(),
    key: v.string(),
    use: v.union(v.literal("view"), v.literal("download"), v.literal("share")),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const config = await bucketOf(ctx, args.organizationId);
    if (args.use === "download") {
      const name = baseName(args.key).replace(/["\\\r\n]/g, "_");
      return await presign(config, "GET", args.key, VIEW_LINK_SECONDS, { downloadName: name });
    }
    return await presign(
      config,
      "GET",
      args.key,
      args.use === "share" ? SHARE_LINK_SECONDS : VIEW_LINK_SECONDS,
    );
  },
});

/**
 * Starts an upload into a folder, keeping the file's own name. A name already taken there
 * gets a number added, so nothing is overwritten. Finish it with `storage.finishUpload`.
 */
export const startUpload = action({
  args: {
    organizationId: v.string(),
    prefix: v.string(),
    fileName: v.string(),
    contentType: v.string(),
    size: v.number(),
  },
  returns: v.object({ uploadId: v.id("uploads"), key: v.string(), ...sendPlanValidator }),
  handler: async (
    ctx,
    args,
  ): Promise<{
    uploadId: Id<"uploads">;
    uploadUrl: string | null;
    parts: PartsPlan | null;
    key: string;
  }> => {
    const config = await bucketOf(ctx, args.organizationId);
    const { userId } = await ctx.runQuery(internal.storage.authorize, {
      organizationId: args.organizationId,
      managersOnly: false,
    });
    checkUploadSize(args.size);
    const problem = nameProblem(args.fileName);
    if (problem) throw fail("invalid_input", problem);
    const wanted = args.fileName.trim();
    const dot = wanted.lastIndexOf(".");
    const stem = dot > 0 ? wanted.slice(0, dot) : wanted;
    const taken = new Set(
      (await listObjects(config, `${args.prefix}${stem}`, 1)).map((object) => object.key),
    );
    const name = freeName(wanted, (candidate) => taken.has(`${args.prefix}${candidate}`));
    const key = `${args.prefix}${name}`;
    const contentType = args.contentType || "application/octet-stream";
    const plan = await prepareSend(config, key, args.size, contentType);
    const uploadId: Id<"uploads"> = await ctx.runMutation(internal.storage.recordUpload, {
      organizationId: args.organizationId,
      key,
      fileName: name,
      contentType,
      size: args.size,
      createdBy: userId,
      ...(plan.partsUploadId ? { partsUploadId: plan.partsUploadId } : {}),
    });
    return { uploadId, uploadUrl: plan.uploadUrl, parts: plan.parts, key };
  },
});

/** Gives a file or folder a new name where it is. */
export const rename = action({
  args: { organizationId: v.string(), key: v.string(), name: v.string() },
  returns: relocated,
  handler: async (ctx, args): Promise<{ moved: number; leftBehind: number }> => {
    const config = await bucketOf(ctx, args.organizationId);
    const problem = nameProblem(args.name);
    if (problem) throw fail("invalid_input", problem);
    return await relocate(ctx, args.organizationId, config, [
      { from: args.key, to: renamedKey(args.key, args.name) },
    ]);
  },
});

/**
 * Renames the kept copies of files made from an upload after the upload was renamed
 * (lib/followRename.ts). One at a time, so a name already taken leaves only that file as
 * it was.
 */
export const followRenamedFiles = internalAction({
  args: {
    organizationId: v.string(),
    moves: v.array(v.object({ from: v.string(), to: v.string() })),
  },
  returns: v.object({ moved: v.number(), skipped: v.number() }),
  handler: async (ctx, args): Promise<{ moved: number; skipped: number }> => {
    const storage = await ctx.runQuery(internal.storage.load, {
      organizationId: args.organizationId,
    });
    if (!storage?.storage?.endpoint) return { moved: 0, skipped: args.moves.length };
    const config = await bucketFor(storage);
    let moved = 0;
    let skipped = 0;
    for (const pair of args.moves.slice(0, MAX_OBJECTS)) {
      if (nameProblem(baseName(pair.to))) {
        skipped++;
        continue;
      }
      try {
        await relocate(ctx, args.organizationId, config, [pair]);
        moved++;
      } catch {
        // Gone already, or the new name is taken: that copy keeps its name.
        skipped++;
      }
    }
    return { moved, skipped };
  },
});

/** Moves files and folders into another folder ("" is the top of the bucket). */
export const move = action({
  args: { organizationId: v.string(), keys: v.array(v.string()), toFolder: v.string() },
  returns: relocated,
  handler: async (ctx, args): Promise<{ moved: number; leftBehind: number }> => {
    const config = await bucketOf(ctx, args.organizationId);
    if (args.keys.length === 0 || args.keys.length > MAX_OBJECTS) {
      throw fail("invalid_input", "Choose what to move.");
    }
    return await relocate(
      ctx,
      args.organizationId,
      config,
      args.keys.map((key) => ({ from: key, to: movedKey(key, args.toFolder) })),
    );
  },
});

/** Deletes files and folders, with everything inside them, from the bucket for good. */
export const remove = action({
  args: { organizationId: v.string(), keys: v.array(v.string()) },
  returns: v.object({ removed: v.number(), leftBehind: v.number() }),
  handler: async (ctx, args): Promise<{ removed: number; leftBehind: number }> => {
    const config = await bucketOf(ctx, args.organizationId);
    const objects: string[] = [];
    for (const key of args.keys) {
      objects.push(...(await objectsOf(config, key)));
      if (objects.length > MAX_OBJECTS) {
        throw fail(
          "too_many",
          `That is more than ${MAX_OBJECTS} files at once. Delete the folders inside it one at a time.`,
        );
      }
    }
    const inUse: string[] = [];
    for (const part of chunks(objects)) {
      inUse.push(
        ...(await ctx.runQuery(internal.fileRecords.brandFilesAmong, {
          organizationId: args.organizationId,
          keys: part,
        })),
      );
    }
    if (inUse.length > 0) {
      throw fail(
        "in_use",
        `"${baseName(inUse[0])}" is your team's logo or music. Take it out of Settings first.`,
      );
    }

    const notDeleted = new Set(await eachOf(objects, (key) => deleteObject(config, key)));
    const gone = objects.filter((key) => !notDeleted.has(key));
    await keepFolders(config, args.keys);
    for (const part of chunks(gone)) {
      await ctx.runMutation(internal.fileRecords.followRecords, {
        organizationId: args.organizationId,
        moves: part.map((from) => ({ from, to: null, etag: "" })),
      });
    }
    await ctx.runMutation(internal.fileRecords.followLinks, {
      organizationId: args.organizationId,
      moves: gone.map((from) => ({ from, to: null })),
      folders: [],
    });
    return { removed: gone.length, leftBehind: notDeleted.size };
  },
});

/**
 * The details read so far for files straight inside a folder that did not come through
 * this app. Live, so each one appears on the page as the toolkit finishes reading it.
 */
export const detailsIn = query({
  args: { organizationId: v.string(), prefix: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const rows = await ctx.db
      .query("bucketFiles")
      .withIndex("by_organization_and_key", (q) =>
        q
          .eq("organizationId", args.organizationId)
          .gte("key", args.prefix)
          .lt("key", `${args.prefix}\uffff`),
      )
      .take(2000);
    return rows
      .filter((row) => row.details && !row.key.slice(args.prefix.length).includes("/"))
      .map((row) => ({ key: row.key, details: row.details! }));
  },
});

/** Has the toolkit read one file (it runs FFprobe) and keeps what it finds. */
export const readOutside = internalAction({
  args: { organizationId: v.string(), key: v.string(), etag: v.string() },
  handler: async (ctx, args) => {
    const connection = await ctx.runQuery(internal.storage.load, {
      organizationId: args.organizationId,
    });
    const step = getStep("media-metadata");
    if (!connection || !step) return;
    try {
      const config = await bucketFor(connection);
      const answer = (await callStep(
        config,
        step,
        { media_url: await presign(config, "GET", args.key, VIEW_LINK_SECONDS) },
        { signal: AbortSignal.timeout(60_000) },
      )) as { response?: unknown } | null;
      const details = readFileDetails(answer?.response);
      if (details) await ctx.runMutation(internal.filesOutside.saveOutside, { ...args, details });
    } catch {
      // Left without details; the next visit after an hour tries again.
    }
  },
});

// ---------------------------------------------------------------------------------------
// The team's folder. Many teams can share one toolkit, and so one bucket, so each team
// works inside "teams/<id>/" (see lib/bucket.ts).

/**
 * Makes the team's folder, so Files shows it right away, and brings in what this app put
 * in the bucket before teams had folders: every upload the team made, which used to sit
 * at its key from the top of the bucket. Their records keep the same key, which now reads
 * from inside the team's folder. Runs when a toolkit is connected; safe to run again.
 */
export const settleTeamFolder = internalAction({
  args: { organizationId: v.string() },
  returns: v.object({ moved: v.number(), leftBehind: v.number() }),
  handler: async (ctx, args): Promise<{ moved: number; leftBehind: number }> => {
    const connection = await ctx.runQuery(internal.storage.load, {
      organizationId: args.organizationId,
    });
    if (!connection) return { moved: 0, leftBehind: 0 };
    const config = await bucketFor(connection);
    if (!(await keyExists(config, ""))) await putFolder(config, "");
    // Every team starts with the same folders (TEAM_FOLDERS), made only where missing.
    const present = new Set(
      (await listObjects(config, "", 5)).flatMap((object) => {
        const parts = object.key.split("/").slice(0, -1);
        return parts.map((_, at) => `${parts.slice(0, at + 1).join("/")}/`);
      }),
    );
    await eachOf(
      TEAM_FOLDERS.filter((folder) => !present.has(folder)),
      (folder) => putFolder(config, folder),
    );

    // The whole bucket, for reaching the old places outside the team's folder.
    const whole: Bucket = { ...config, root: "" };
    const keys: string[] = await ctx.runQuery(internal.fileRecords.uploadKeys, {
      organizationId: args.organizationId,
    });
    let moved = 0;
    const leftBehind = await eachOf(keys, async (key) => {
      if (await keyExists(config, key)) return;
      if (!(await keyExists(whole, key))) return;
      await copyObject(whole, key, `${config.root}${key}`);
      await deleteObject(whole, key);
      moved++;
    });
    // Uploads from before the folders had names (uploads/<random id>/<file>) move into
    // Uploads under their own names, with everything that points at them.
    await tidyOldUploads(ctx, args.organizationId, config);
    return { moved, leftBehind: leftBehind.length };
  },
});

/**
 * Gives every team with storage the same folders and tidies its old uploads (settleTeamFolder).
 * Run once after deploying: `npx convex run files:settleEveryTeam`.
 */
export const settleEveryTeam = internalAction({
  args: {},
  returns: v.number(),
  handler: async (ctx): Promise<number> => {
    const teams: string[] = await ctx.runQuery(internal.fileRecords.teamsWithStorage, {});
    for (const organizationId of teams) {
      await ctx.scheduler.runAfter(0, internal.files.settleTeamFolder, { organizationId });
    }
    return teams.length;
  },
});

/**
 * The toolkit saves what it makes at the top of its bucket, outside every team's folder.
 * When a run finishes, its finished files are copied into the team's folder, under
 * Finished/<automation>/, with readable names, so they show in Files. The run keeps its
 * own links, so nothing that already points at a file changes.
 */
export const keepFinished = internalAction({
  // again: started again after a backend restart cut it off (convex/keepAgain.ts); files
  // the first try already copied are used as they are, not copied a second time.
  args: { runId: v.id("runs"), again: v.optional(v.boolean()) },
  returns: v.array(v.string()),
  handler: async (ctx, args): Promise<string[]> => {
    const found: {
      organizationId: string;
      automationName: string;
      /** The client's folder when the automation was for a client, such as "Clients/Acme/". */
      deliveryFolder: string | null;
      /** Who filmed it, when a step of the automation names a creator. */
      creator: string | null;
      files: { link: string; name: string; label: string | null; platform: string | null }[];
    } | null = await ctx.runQuery(internal.fileRecords.finishedOfRun, { runId: args.runId });
    if (!found || found.files.length === 0) {
      await ctx.runMutation(internal.libraryJobs.keepEnded, { runId: args.runId });
      return [];
    }
    // Where each file ended up inside the team's folder, for the content library.
    const placed: { link: string; key: string }[] = [];
    const kept: string[] = [];
    const adFiles: AdFile[] = [];
    // Kept files that no run links to, such as the ad files list.
    const extra: string[] = [];
    const connection = await ctx.runQuery(internal.storage.load, {
      organizationId: found.organizationId,
    });
    if (connection?.storage?.endpoint) {
      const config = await bucketFor(connection);
      const whole: Bucket = { ...config, root: "" };
      const address = {
        endpoint: connection.storage.endpoint,
        bucket: connection.storage.bucket,
        ...(connection.storage.publicUrl ? { publicUrl: connection.storage.publicUrl } : {}),
      };
      const folderName = (found.automationName.trim() || "Automation").replace(/[/\\]/g, "-");
      const folder = `${found.deliveryFolder ?? FINISHED_FOLDER}${nameProblem(folderName) ? "Automation" : folderName}/`;
      // Names already used in each folder files go into, read once per folder.
      const takenIn = new Map<string, Set<string>>();
      const takenOf = async (where: string) => {
        let names = takenIn.get(where);
        if (!names) {
          names = new Set(
            (await listObjects(config, where, 1)).map((object) => object.key.slice(where.length)),
          );
          takenIn.set(where, names);
        }
        return names;
      };
      const taken = await takenOf(folder);
      for (const file of found.files) {
        const from = keyOfUrl(address, file.link);
        if (from === null) continue;
        // Already in this team's folder: nothing to copy.
        if (from.startsWith(config.root)) {
          placed.push({ link: file.link, key: from.slice(config.root.length) });
          continue;
        }
        // In another team's folder: not this team's to copy.
        if (from.startsWith("teams/")) continue;
        const ending = endingOf(from);
        const wanted = file.name.toLowerCase().endsWith(ending)
          ? file.name
          : `${file.name}${ending}`;
        // A clip made for one platform goes in that platform's folder, such as
        // Instagram/Reels/, unless the automation delivers to a client's folder.
        const onPlatform = found.deliveryFolder ? null : platformFolder(file.platform);
        const into = onPlatform ?? folder;
        const names = onPlatform ? await takenOf(onPlatform) : taken;
        // Ad files go in a folder per creator, then per shape, such as Jane/9x16/.
        const sub = onPlatform ? "" : adFolder(file.label, found.creator);
        const copied = args.again
          ? await copiedBefore(config, whole, from, `${into}${sub}`, wanted.replace(/[/\\]/g, "-"))
          : null;
        const name =
          copied ??
          freeName(wanted.replace(/[/\\]/g, "-"), (candidate) => names.has(`${sub}${candidate}`));
        names.add(`${sub}${name}`);
        try {
          if (!copied) await copyObject(whole, from, `${config.root}${into}${sub}${name}`);
          kept.push(`${into}${sub}${name}`);
          placed.push({ link: file.link, key: `${into}${sub}${name}` });
          // Hook and body takes are raw footage for ads, not ads, so they are not listed.
          if (file.label && !takeFolder(file.label)) {
            adFiles.push({ name, folder: sub, label: file.label, creator: found.creator });
          }
        } catch {
          // Left where the toolkit put it; the run still links to it there.
        }
      }
      // A list of the ad files beside them, ready to fill in and take to an ads manager.
      if (adFiles.length > 0) {
        // Started again: the list the first try wrote is written over, not added to.
        const listName =
          args.again && taken.has(AD_FILES_NAME)
            ? AD_FILES_NAME
            : freeName(AD_FILES_NAME, (candidate) => taken.has(candidate));
        try {
          await putText(
            config,
            `${folder}${listName}`,
            adFilesCsv(adFiles),
            "text/csv; charset=utf-8",
          );
          kept.push(`${folder}${listName}`);
          extra.push(`${folder}${listName}`);
        } catch {
          // The files are kept all the same; only the list is missing.
        }
      }
    }
    await ctx.runMutation(internal.libraryJobs.addFinished, { runId: args.runId, kept: placed });
    await ctx.runMutation(internal.alerts.runFinished, {
      runId: args.runId,
      count: placed.length,
      files: placed.map((one) => one.link),
    });
    // An automation switched to send its files to Dropbox, Google Drive or OneDrive: the kept copies
    // go there too.
    await ctx.runMutation(internal.dropboxSend.queueSends, {
      runId: args.runId,
      keys: [...placed.map((one) => one.key), ...extra],
    });
    await ctx.runMutation(internal.googleDriveSend.queueSends, {
      runId: args.runId,
      keys: [...placed.map((one) => one.key), ...extra],
    });
    // And to OneDrive.
    await ctx.runMutation(internal.oneDriveSend.queueSends, {
      runId: args.runId,
      keys: [...placed.map((one) => one.key), ...extra],
    });
    return kept;
  },
});
