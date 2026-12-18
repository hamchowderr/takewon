import {
  captionFileFormat,
  captionLines,
  cleanTags,
  librarySearchText,
  readShortId,
  snippetAround,
} from "@takewon/automation-core";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { followStartRename } from "./lib/followRename";
import { backgroundPool } from "./lib/pools";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalAction, mutation, query } from "./_generated/server";
import { MANAGER_ROLES, requireMember } from "./lib/teamAuthz";
import { bucketForFile, presign } from "./lib/bucket";
import {
  addUploadToLibrary,
  deleteLibraryItem,
  inReviewOf,
  librarySettingsOf,
  MAX_BRIEF,
  briefOf,
} from "./lib/library";
import { libraryKindValidator } from "./tables/validators";

import { CATCH_UP_AT_ONCE, MAX_CAPTION_BYTES, readTranscriptOf } from "./lib/transcriptFiles";
import {
  FILL_RUNS,
  FILL_UPLOADS,
  LIST_LIMIT,
  MAX_AT_ONCE,
  PREVIEW_LINK_SECONDS,
  READ_LINK_SECONDS,
  addRunFiles,
  clientsOf,
  fail,
  fileRunsOf,
  linksFor,
  loadItem,
  summaryOf,
  MOMENTS_PER_FILE,
  linkSourceOf,
  videoCaptioned,
} from "./lib/libraryItems";
import { usableAsBroll } from "./lib/broll";
import { reuseKnownWork } from "./sameFiles";

/** Every file in the team's library, newest first, with the team's library settings. */
export const list = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { role } = await requireMember(ctx, args.organizationId);
    const items = await ctx.db
      .query("libraryItems")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(LIST_LIMIT);
    const byId = new Map(items.map((item) => [item._id as string, item]));
    const made = new Map<string, number>();
    for (const item of items) {
      if (item.parentId) made.set(item.parentId, (made.get(item.parentId) ?? 0) + 1);
    }
    // A parent older than the newest LIST_LIMIT files is read on its own.
    for (const item of items) {
      if (item.parentId && !byId.has(item.parentId)) {
        const parent = await ctx.db.get(item.parentId);
        if (parent) byId.set(parent._id, parent);
      }
    }
    const settings = await librarySettingsOf(ctx, args.organizationId);
    const clients = await clientsOf(ctx, args.organizationId);
    const inReview = await inReviewOf(ctx, args.organizationId);
    return {
      items: items.map((item) => summaryOf(item, byId, made, clients, inReview)),
      searchNewFiles: settings.searchNewFiles,
      filled: settings.filledAt !== null,
      canChangeSettings: MANAGER_ROLES.includes(role),
      tags: [...new Set(items.flatMap((item) => item.tags))].sort(),
      clients: [...clients.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((client) => ({ _id: client._id, name: client.name })),
    };
  },
});

/** One library file: where it came from, what was made from it, and what was said in it. */
/**
 * The automations that ran on a file's upload, newest first: each run's automation, how it
 * ended or that it is still going, how it started, and how many files it made. Test runs
 * of one step are left out. Members only.
 */
export const runsOnFile = query({
  args: { itemId: v.id("libraryItems") },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.itemId);
    if (!item) return null;
    await requireMember(ctx, item.organizationId);
    return await fileRunsOf(ctx, item);
  },
});

/** The same as runsOnFile, found by the upload, for the first upload while setting up. */
export const runsOnUpload = query({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (!upload) return null;
    await requireMember(ctx, upload.organizationId);
    const item = await ctx.db
      .query("libraryItems")
      .withIndex("by_upload", (q) => q.eq("uploadId", args.uploadId))
      .first();
    return item ? await fileRunsOf(ctx, item) : null;
  },
});

export const get = query({
  args: { itemId: v.id("libraryItems") },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.itemId);
    if (!item) return null;
    await requireMember(ctx, item.organizationId);
    const parent = item.parentId ? await ctx.db.get(item.parentId) : null;
    const children = await ctx.db
      .query("libraryItems")
      .withIndex("by_parent", (q) => q.eq("parentId", item._id))
      .take(200);
    const pieces = await ctx.db
      .query("transcriptPieces")
      .withIndex("by_item_and_start", (q) => q.eq("itemId", item._id))
      .take(2000);
    const byId = new Map<string, Doc<"libraryItems">>(parent ? [[parent._id, parent]] : []);
    byId.set(item._id, item);
    const captionFormat = captionFileFormat(item.key ?? item.url ?? "");
    const captionsFor = captionFormat ? await videoCaptioned(ctx, item, parent) : null;
    const clients = await clientsOf(ctx, item.organizationId);
    // An upload's storyboard is drafted once its transcript is in; this says whether it is.
    const drafted =
      item.source === "upload" &&
      (await ctx.db
        .query("storyboards")
        .withIndex("by_library_item", (q) => q.eq("libraryItemId", item._id))
        .first()) !== null;
    const upload = item.uploadId ? await ctx.db.get(item.uploadId) : null;
    return {
      ...summaryOf(
        item,
        byId,
        new Map([[item._id as string, children.length]]),
        clients,
        await inReviewOf(ctx, item.organizationId),
      ),
      details: item.details ?? null,
      // Its own brief, and, when it has none, the one it follows from the file it was made from.
      brief: item.brief ?? "",
      briefFrom:
        !item.brief?.trim() && parent && (await briefOf(ctx, parent._id))
          ? { _id: parent._id, shortId: parent.shortId, title: parent.title }
          : null,
      storyboardDrafted: drafted,
      // Where it is in the team's storage, for deleting it from there; null for a link.
      key: item.key ?? null,
      // The page a video brought in from a link came from (older files keep it on the upload).
      ...linkSourceOf(item.sourceUrl ?? upload?.sourceUrl),
      // The upload it came in as: its link, its look, and who shared it.
      upload: upload
        ? {
            _id: upload._id,
            fileName: upload.fileName,
            size: upload.size,
            sharedBy: upload.sharedBy ?? null,
          }
        : null,
      runId: item.runId ?? null,
      // Part of a carousel: its slides, PDF and zip are shown together (carousels.forItem).
      inCarousel: item.carousel !== undefined,
      automationId: item.runId ? ((await ctx.db.get(item.runId))?.automationId ?? null) : null,
      transcriptError:
        item.transcript?.status === "failed" ? (item.transcript.error ?? null) : null,
      // For a video: whether it is used as B-Roll, by hand or by how it looks.
      broll:
        item.kind === "video"
          ? {
              use: item.broll ?? ("auto" as const),
              looked: item.look?.status ?? null,
              looksLike: item.look?.brollLike ?? null,
              usable: usableAsBroll(item),
            }
          : null,
      children: children
        .sort((a, b) => a._creationTime - b._creationTime)
        .map((child) => summaryOf(child, byId, new Map(), clients)),
      pieces: pieces.map((piece) => ({
        start: piece.start,
        end: piece.end,
        text: piece.text,
        ...(piece.words ? { words: piece.words } : {}),
      })),
      captionFormat,
      captionsFor: captionsFor
        ? { _id: captionsFor._id, shortId: captionsFor.shortId, title: captionsFor.title }
        : null,
    };
  },
});

/**
 * Searches the team's library: what was said in each file (the moments it was said), and
 * each file's ID, title, tags and automation. A short ID on its own ("C99") finds that file.
 */
export const search = query({
  args: { organizationId: v.string(), text: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const text = args.text.trim().slice(0, 200);
    if (!text) return [];

    const found = new Map<
      string,
      { item: Doc<"libraryItems">; moments: { start: number; text: string }[]; order: number }
    >();
    let order = 0;
    const note = (item: Doc<"libraryItems">) => {
      const known = found.get(item._id);
      if (known) return known;
      const entry = { item, moments: [], order: order++ };
      found.set(item._id, entry);
      return entry;
    };

    const shortId = readShortId(text);
    if (shortId) {
      const exact = await ctx.db
        .query("libraryItems")
        .withIndex("by_organization_and_shortId", (q) =>
          q.eq("organizationId", args.organizationId).eq("shortId", shortId),
        )
        .first();
      if (exact) note(exact);
    }

    const spoken = await ctx.db
      .query("transcriptPieces")
      .withSearchIndex("search_speech", (q) =>
        q.search("text", text).eq("organizationId", args.organizationId),
      )
      .take(80);
    for (const piece of spoken) {
      const item = found.get(piece.itemId)?.item ?? (await ctx.db.get(piece.itemId));
      if (!item) continue;
      const entry = note(item);
      if (entry.moments.length < MOMENTS_PER_FILE) {
        entry.moments.push({ start: piece.start, text: snippetAround(piece.text, text) });
      }
    }

    const named = await ctx.db
      .query("libraryItems")
      .withSearchIndex("search_text", (q) =>
        q.search("searchText", text).eq("organizationId", args.organizationId),
      )
      .take(50);
    for (const item of named) note(item);

    const byId = new Map([...found.values()].map(({ item }) => [item._id as string, item]));
    for (const { item } of found.values()) {
      if (item.parentId && !byId.has(item.parentId)) {
        const parent = await ctx.db.get(item.parentId);
        if (parent) byId.set(parent._id, parent);
      }
    }
    const clients = await clientsOf(ctx, args.organizationId);
    return [...found.values()]
      .sort((a, b) => a.order - b.order)
      .map(({ item, moments }) => ({
        ...summaryOf(item, byId, new Map(), clients),
        moments: moments.sort((a, b) => a.start - b.start),
      }));
  },
});

/** The library file with this short ID ("C99"), or null. For people and the agent. */
export const byShortId = query({
  args: { organizationId: v.string(), shortId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const shortId = readShortId(args.shortId);
    if (!shortId) return null;
    const item = await ctx.db
      .query("libraryItems")
      .withIndex("by_organization_and_shortId", (q) =>
        q.eq("organizationId", args.organizationId).eq("shortId", shortId),
      )
      .first();
    return item ? { _id: item._id, shortId: item.shortId, title: item.title } : null;
  },
});

/** Renames a library file. The file in storage keeps its name. */
export const rename = mutation({
  args: { itemId: v.id("libraryItems"), title: v.string() },
  handler: async (ctx, args) => {
    const { item } = await loadItem(ctx, args.itemId);
    const title = args.title.replace(/\s+/g, " ").trim().slice(0, 200);
    if (!title) fail("invalid_input", "Give the file a name.");
    await ctx.db.patch(item._id, {
      title,
      searchText: librarySearchText({ ...item, title }),
    });
    // What was made from it follows, unless someone renamed those by hand.
    const followed = await followStartRename(ctx, item, item.title, title);
    return { followed };
  },
});

/** Sets a library file's tags. */
export const setTags = mutation({
  args: { itemId: v.id("libraryItems"), tags: v.array(v.string()) },
  handler: async (ctx, args) => {
    const { item } = await loadItem(ctx, args.itemId);
    const tags = cleanTags(args.tags);
    await ctx.db.patch(item._id, { tags, searchText: librarySearchText({ ...item, tags }) });
  },
});

/**
 * Sets a video's brief: how it should be paced and cut, which Best Moments, Chapters, Plan
 * B-Roll, Plan Motion Graphics and Suggest Scenes follow. Empty takes it away.
 */
export const setBrief = mutation({
  args: { itemId: v.id("libraryItems"), brief: v.string() },
  handler: async (ctx, args) => {
    const { item } = await loadItem(ctx, args.itemId);
    if (item.kind !== "video" && item.kind !== "audio") {
      fail("invalid_input", "Only a video or a recording has a brief.");
    }
    const brief = args.brief.trim();
    if (brief.length > MAX_BRIEF) {
      fail("invalid_input", `A brief is at most ${MAX_BRIEF} letters.`);
    }
    await ctx.db.patch(item._id, { brief: brief || undefined });
  },
});

/** Gives a library file one to five stars, or takes them away with null. */
export const setRating = mutation({
  args: { itemId: v.id("libraryItems"), rating: v.union(v.null(), v.number()) },
  handler: async (ctx, args) => {
    const { item } = await loadItem(ctx, args.itemId);
    if (
      args.rating !== null &&
      (!Number.isInteger(args.rating) || args.rating < 1 || args.rating > 5)
    ) {
      fail("invalid_input", "A rating is one to five stars.");
    }
    await ctx.db.patch(item._id, { rating: args.rating ?? undefined });
  },
});

/**
 * Says which client a library file is for, or the team itself with null. Files made from
 * it that went with its old client follow it, so a whole episode and its clips move at once.
 */
export const setClient = mutation({
  args: { itemId: v.id("libraryItems"), clientId: v.union(v.id("clients"), v.null()) },
  handler: async (ctx, args) => {
    const { item } = await loadItem(ctx, args.itemId);
    if (args.clientId) {
      const client = await ctx.db.get(args.clientId);
      if (!client || client.organizationId !== item.organizationId) {
        fail("not_found", "That client is gone.");
      }
    }
    const before = item.clientId;
    const next = args.clientId ?? undefined;
    if (before === next) return;
    await ctx.db.patch(item._id, { clientId: next });
    const waiting = [item._id];
    let moved = 0;
    while (waiting.length && moved < 500) {
      const children = await ctx.db
        .query("libraryItems")
        .withIndex("by_parent", (q) => q.eq("parentId", waiting.pop()!))
        .take(200);
      for (const child of children) {
        if (child.clientId !== before) continue;
        await ctx.db.patch(child._id, { clientId: next });
        waiting.push(child._id);
        moved++;
      }
    }
  },
});

/** Takes a file out of the library. The file itself stays in storage. */
export const remove = mutation({
  args: { itemId: v.id("libraryItems") },
  handler: async (ctx, args) => {
    const { item } = await loadItem(ctx, args.itemId);
    await deleteLibraryItem(ctx, item._id);
  },
});

/**
 * Kept for screens on an older version: every new video and sound is now transcribed, so
 * the setting no longer changes anything.
 */
export const setSearchNewFiles = mutation({
  args: { organizationId: v.string(), on: v.boolean() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const { row } = await librarySettingsOf(ctx, args.organizationId);
    if (row) await ctx.db.patch(row._id, { searchNewFiles: args.on });
    else {
      await ctx.db.insert("librarySettings", {
        organizationId: args.organizationId,
        searchNewFiles: args.on,
      });
    }
  },
});

/**
 * Adds the files a team had before the library existed: its uploads and the finished files
 * of its recent runs, oldest first so the numbers run in order. Done once per team.
 */
export const fill = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const settings = await librarySettingsOf(ctx, args.organizationId);
    if (settings.filledAt !== null) return;
    // Marked first, so a second open of the page while this runs adds nothing twice.
    if (settings.row) await ctx.db.patch(settings.row._id, { filledAt: Date.now() });
    else {
      await ctx.db.insert("librarySettings", {
        organizationId: args.organizationId,
        searchNewFiles: false,
        filledAt: Date.now(),
      });
    }

    const uploads = await ctx.db
      .query("uploads")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(FILL_UPLOADS);
    const runs = await ctx.db
      .query("runs")
      .withIndex("by_organization_and_status", (q) =>
        q.eq("organizationId", args.organizationId).eq("status", "done"),
      )
      .order("desc")
      .take(FILL_RUNS);
    type Entry = { at: number; upload?: Doc<"uploads">; run?: Doc<"runs"> };
    const entries: Entry[] = [
      ...uploads.map((upload) => ({ at: upload._creationTime, upload })),
      ...runs
        .filter((run) => !run.test)
        .map((run) => ({ at: run.finishedAt ?? run._creationTime, run })),
    ].sort((a, b) => a.at - b.at);
    for (const entry of entries) {
      if (entry.upload) await addUploadToLibrary(ctx, entry.upload);
      else if (entry.run) await addRunFiles(ctx, entry.run, new Map());
    }
  },
});

/** Links to show and play the library files on screen, signed for six hours. */
export const previewLinks = action({
  args: { organizationId: v.string(), itemIds: v.array(v.id("libraryItems")) },
  returns: v.array(v.object({ itemId: v.id("libraryItems"), url: v.string() })),
  handler: async (ctx, args): Promise<{ itemId: Id<"libraryItems">; url: string }[]> => {
    if (args.itemIds.length > MAX_AT_ONCE) {
      fail("too_many", `Ask for up to ${MAX_AT_ONCE} files at a time.`);
    }
    return await linksFor(ctx, args.organizationId, args.itemIds, PREVIEW_LINK_SECONDS);
  },
});

/**
 * Library files to share in a chat app, by short ID ("C99"): what each is, and a link to
 * the file itself in the team's storage, signed for a week, that plays in any browser
 * with no sign-in. The agent attaches the file in the chat when it fits the app's limit.
 */
export const shareLinks = action({
  args: { organizationId: v.string(), shortIds: v.array(v.string()) },
  returns: v.array(
    v.object({
      shortId: v.string(),
      title: v.string(),
      kind: libraryKindValidator,
      size: v.union(v.number(), v.null()),
      url: v.string(),
      expiresAt: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    if (args.shortIds.length > 10) fail("too_many", "Share up to 10 files at a time.");
    const items: {
      itemId: Id<"libraryItems">;
      shortId: string;
      title: string;
      kind: "video" | "audio" | "image" | "other";
      size: number | null;
    }[] = await ctx.runQuery(internal.libraryJobs.sharedByShortIds, args);
    const links = await linksFor(
      ctx,
      args.organizationId,
      items.map((item) => item.itemId),
      READ_LINK_SECONDS,
    );
    const expiresAt = Date.now() + READ_LINK_SECONDS * 1000;
    return items.flatMap(({ itemId, ...item }) => {
      const link = links.find((one) => one.itemId === itemId);
      return link ? [{ ...item, url: link.url, expiresAt }] : [];
    });
  },
});

/**
 * Runs one of the team's automations, as it is published, on a library file: old content
 * through a new automation. What it makes joins the library as made from this file.
 */
export const runAutomation = action({
  args: { itemId: v.id("libraryItems"), automationId: v.id("automations") },
  returns: v.id("runs"),
  handler: async (ctx, args): Promise<Id<"runs">> => {
    const { item } = await ctx.runQuery(internal.libraryJobs.runTarget, args);
    const [link] = await linksFor(ctx, item.organizationId, [item._id], READ_LINK_SECONDS);
    if (!link) fail("no_storage", "This file cannot be reached. Check your toolkit connection.");
    return await ctx.runMutation(internal.libraryJobs.startRunOn, { ...args, fileUrl: link.url });
  },
});

// Making files searchable: each is transcribed on the team's own toolkit (Whisper, no AI
// tokens), and the timed words are kept in pieces.

/** Sends library files to be transcribed. Videos and sounds only; others are skipped. */
export const makeSearchable = action({
  args: { organizationId: v.string(), itemIds: v.array(v.id("libraryItems")) },
  returns: v.number(),
  handler: async (ctx, args): Promise<number> => {
    if (args.itemIds.length > MAX_AT_ONCE) {
      fail("too_many", `Send up to ${MAX_AT_ONCE} files at a time.`);
    }
    const links = await linksFor(ctx, args.organizationId, args.itemIds, READ_LINK_SECONDS);
    let sent = 0;
    for (const link of links) {
      const started = await ctx.runMutation(internal.libraryTranscripts.startTranscript, {
        itemId: link.itemId,
        mediaUrl: link.url,
        asMember: true,
      });
      if (started) sent++;
      // A video is also looked at, so it can be found as B-Roll by what it shows.
      await ctx.runMutation(internal.broll.startLook, { itemId: link.itemId, mediaUrl: link.url });
    }
    return sent;
  },
});

/** Transcribes a new library file: every video and sound is, brought in or made. */
export const transcribe = internalAction({
  args: { itemId: v.id("libraryItems") },
  handler: async (ctx, args) => {
    const item = await ctx.runQuery(internal.libraryTranscripts.loadInternal, args);
    if (!item) return;
    // The very same file brought in before keeps its transcript (sameFiles.ts).
    if (item.uploadId && (await reuseKnownWork(ctx, item.uploadId))) return;
    const connection = await ctx.runQuery(internal.storage.load, {
      organizationId: item.organizationId,
    });
    let url = item.url ?? null;
    if (item.key && connection) {
      try {
        url = await presign(
          await bucketForFile(connection, item),
          "GET",
          item.key,
          READ_LINK_SECONDS,
        );
      } catch {
        url = null;
      }
    }
    if (!url) {
      await ctx.runMutation(internal.libraryTranscripts.transcriptNotStarted, {
        itemId: item._id,
        error: "The file could not be reached in your storage.",
      });
      return;
    }
    await ctx.runMutation(internal.libraryTranscripts.startTranscript, {
      itemId: item._id,
      mediaUrl: url,
      asMember: false,
    });
  },
});

/**
 * Sends each video and sound the team brought in that has no transcript yet to be
 * transcribed, once. Safe to call on every visit: files already on their way, done or
 * failed are left alone. Returns how many were sent.
 */
export const catchUpTranscripts = mutation({
  args: { organizationId: v.string() },
  returns: v.number(),
  handler: async (ctx, args): Promise<number> => {
    await requireMember(ctx, args.organizationId);
    const items = await ctx.db
      .query("libraryItems")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(LIST_LIMIT);
    const missing = items.filter(
      (item) =>
        (item.kind === "video" || item.kind === "audio") &&
        !item.transcript &&
        !captionFileFormat(item.key ?? item.url ?? ""),
    );
    const sent = missing.slice(0, CATCH_UP_AT_ONCE);
    for (const item of sent) {
      await ctx.db.patch(item._id, { transcript: { status: "working", at: Date.now() } });
      await backgroundPool.enqueueAction(ctx, internal.library.transcribe, {
        itemId: item._id,
      });
    }
    return sent.length;
  },
});

export const readTranscript = internalAction({
  args: { jobId: v.id("jobs") },
  handler: (ctx, args) => readTranscriptOf(ctx, args),
});

/** Reads a caption file in the library (SRT, WebVTT or ASS) into timed lines. */
export const readCaptions = internalAction({
  args: { itemId: v.id("libraryItems") },
  handler: async (ctx, args) => {
    const item = await ctx.runQuery(internal.libraryTranscripts.loadInternal, args);
    if (!item) return;
    const format = captionFileFormat(item.key ?? item.url ?? "");
    if (!format) return;
    let lines: { start: number; end: number; text: string }[] | null = null;
    try {
      const connection = await ctx.runQuery(internal.storage.load, {
        organizationId: item.organizationId,
      });
      const url =
        item.key && connection
          ? await presign(await bucketForFile(connection, item), "GET", item.key, 600)
          : (item.url ?? null);
      if (url) {
        const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
        if (response.ok) {
          const text = await response.text();
          if (text.length <= MAX_CAPTION_BYTES) lines = captionLines(text, format);
        }
      }
    } catch {
      lines = null;
    }
    await ctx.runMutation(internal.libraryTranscripts.saveCaptionLines, {
      itemId: item._id,
      lines: lines ?? undefined,
    });
  },
});
