import { freeName, keyOfUrl, nameProblem } from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "../_generated/server";
import { isMember, memberOrCaller, type TeamCaller } from "../lib/teamAuthz";
import { bucketOf, copyObject, listObjects, storageConnection } from "../lib/bucket";
import { addLibraryItem } from "../lib/library";
import { brandOf, enqueueJob } from "../lib/queue";
import type { Part, Scene, TakeFiles } from "../lib/storyboard";
import { sceneRequest } from "../lib/storyboardRender";
import { type PlannedTake, planTake } from "../lib/storyboardVideos";

/**
 * Making a storyboard into one finished video. Each take is made in its scene by its own
 * job, so the team's limit on jobs at once, and the fair share of a shared toolkit, apply to
 * it like any other work; the takes are then joined in order, and the video is kept in
 * Files under Finished/Storyboard/.
 */

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

/** Where the finished videos are kept in the team's folder. */
const FOLDER = "Finished/Storyboard/";
/** How many of a storyboard's videos are listed with it. */
const SHOWN = 5;

/** Starts making the storyboard, or one chapter of it, into a video. */
const started = v.object({
  videoId: v.id("storyboardVideos"),
  takes: v.number(),
  skipped: v.array(v.number()),
  plain: v.array(v.number()),
});

type Take = Doc<"storyboardTakes">;
type Planned = PlannedTake;
type Made = Extract<Planned, { segment: unknown }>;

/**
 * The takes to make, in order, each with its number through the whole storyboard, as on
 * the page. Only one chapter's takes when a chapter is given.
 */
export function numberedTakes<T extends { chapterId?: unknown }>(
  chapters: { _id: unknown }[],
  takes: T[],
  chapterId: unknown,
): { take: T; number: number }[] {
  const ordered: { take: T; number: number }[] = [];
  let number = 0;
  for (const each of chapters) {
    for (const take of takes.filter((one) => one.chapterId === each._id)) {
      number += 1;
      if (!chapterId || chapterId === each._id) ordered.push({ take, number });
    }
  }
  return ordered;
}

/** Refuses while another video of the storyboard is being made. */
async function refuseWhileBusy(ctx: MutationCtx, storyboardId: Id<"storyboards">) {
  const working = await ctx.db
    .query("storyboardVideos")
    .withIndex("by_storyboard", (q) => q.eq("storyboardId", storyboardId))
    .order("desc")
    .take(SHOWN);
  if (working.some((video) => video.status === "working")) {
    fail("busy", "A video of this storyboard is being made. Wait for it to finish first.");
  }
}

/** The storyboard's chapters and takes, each in order. */
async function chaptersAndTakes(ctx: MutationCtx, storyboardId: Id<"storyboards">) {
  const chapters = await ctx.db
    .query("storyboardChapters")
    .withIndex("by_storyboard", (q) => q.eq("storyboardId", storyboardId))
    .collect();
  const takes = await ctx.db
    .query("storyboardTakes")
    .withIndex("by_storyboard", (q) => q.eq("storyboardId", storyboardId))
    .collect();
  return {
    chapters: chapters.sort((a, b) => a.order - b.order),
    takes: takes.sort((a, b) => a.order - b.order),
  };
}

/** Plans each take in its scene: a part of the video, or skipped when its file is not in. */
async function planTakes(
  ctx: MutationCtx,
  organizationId: string,
  ordered: { take: Take; number: number }[],
): Promise<Planned[]> {
  const accent = (await brandOf(ctx, organizationId)).color;
  const planned: Planned[] = [];
  for (const { take, number } of ordered) {
    const files = take.files as TakeFiles;
    const scene = {
      line: take.line,
      scene: take.scene as Scene,
      parts: take.parts as Part[],
      files,
    };
    planned.push(await planTake(ctx, organizationId, scene, number, accent));
  }
  return planned;
}

/** The video's title: the project's or library item's name, and the chapter's. */
async function videoTitle(
  ctx: MutationCtx,
  board: Doc<"storyboards">,
  chapter: Doc<"storyboardChapters"> | null | undefined,
): Promise<string> {
  const project = board.projectId ? await ctx.db.get(board.projectId) : null;
  const item = board.libraryItemId ? await ctx.db.get(board.libraryItemId) : null;
  const name = project?.name ?? item?.title ?? "Storyboard";
  return (chapter ? `${name}, ${chapter.title}` : name).slice(0, 160);
}

/** Queues a job per take to make it in its scene, tied to the video. */
async function queueTakes(
  ctx: MutationCtx,
  board: Doc<"storyboards">,
  videoId: Id<"storyboardVideos">,
  made: Made[],
  userId: string,
): Promise<{ number: number; jobId: Id<"jobs"> }[]> {
  const jobs: { number: number; jobId: Id<"jobs"> }[] = [];
  for (const one of made) {
    const queued = await enqueueJob(ctx, {
      organizationId: board.organizationId,
      stepId: "ffmpeg-compose",
      input: sceneRequest(one.segment, board.aspect),
      createdBy: userId,
    });
    if (!queued.ok) return fail(queued.code, queued.message);
    await ctx.db.patch(queued.jobId, { storyboardVideoId: videoId });
    jobs.push({ number: one.number, jobId: queued.jobId });
  }
  return jobs;
}

async function startVideo(
  ctx: MutationCtx,
  args: { storyboardId: Id<"storyboards"> | null; chapterId?: Id<"storyboardChapters"> | null },
  as?: TeamCaller,
) {
  const board = args.storyboardId ? await ctx.db.get(args.storyboardId) : null;
  if (!board) return fail("not_found", "That storyboard is gone.");
  const { userId } = await memberOrCaller(ctx, board.organizationId, as);
  await refuseWhileBusy(ctx, board._id);
  const { chapters, takes } = await chaptersAndTakes(ctx, board._id);
  const chapter = args.chapterId ? chapters.find((one) => one._id === args.chapterId) : null;
  if (args.chapterId !== undefined && !chapter) fail("not_found", "That chapter is gone.");
  const ordered = numberedTakes(chapters, takes, chapter?._id);
  if (ordered.length === 0) fail("empty", "Add a take first, so there is something to make.");

  const planned = await planTakes(ctx, board.organizationId, ordered);
  const made = planned.flatMap((one) => ("segment" in one ? [one] : []));
  const skipped = planned.flatMap((one) => ("skipped" in one ? [one.number] : []));
  if (made.length === 0) {
    fail(
      "empty",
      chapter
        ? "None of this chapter's takes has its file in yet, so there is nothing to make."
        : "None of the takes has its file in yet, so there is nothing to make.",
    );
  }
  const plain = made.filter((one) => one.plain).map((one) => one.number);
  const videoId = await ctx.db.insert("storyboardVideos", {
    organizationId: board.organizationId,
    storyboardId: board._id,
    ...(chapter ? { chapterId: chapter._id } : {}),
    title: await videoTitle(ctx, board, chapter),
    aspect: board.aspect,
    status: "working",
    takes: [],
    skipped,
    plain,
    startedBy: userId,
  });
  const jobs = await queueTakes(ctx, board, videoId, made, userId);
  await ctx.db.patch(videoId, { takes: jobs });
  await ctx.scheduler.runAfter(0, internal.automations.jobs.pumpTeam, {
    organizationId: board.organizationId,
  });
  return { videoId, takes: jobs.length, skipped, plain };
}

export const start = mutation({
  args: {
    storyboardId: v.id("storyboards"),
    chapterId: v.optional(v.id("storyboardChapters")),
  },
  returns: started,
  handler: (ctx, args) => startVideo(ctx, args),
});

/** `start` for an MCP client, as the person it signed in as. */
export const startAs = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    storyboardId: v.string(),
    chapterId: v.optional(v.string()),
  },
  returns: started,
  handler: (ctx, { organizationId, userId, storyboardId, chapterId }) =>
    startVideo(
      ctx,
      {
        storyboardId: ctx.db.normalizeId("storyboards", storyboardId),
        ...(chapterId ? { chapterId: ctx.db.normalizeId("storyboardChapters", chapterId) } : {}),
      },
      { organizationId, userId },
    ),
});

/** A storyboard's latest videos, newest first, with how far along each one is. */
export const list = query({
  args: { storyboardId: v.id("storyboards") },
  handler: async (ctx, args) => {
    const board = await ctx.db.get(args.storyboardId);
    if (!board || !(await isMember(ctx, board.organizationId))) return [];
    const videos = await ctx.db
      .query("storyboardVideos")
      .withIndex("by_storyboard", (q) => q.eq("storyboardId", board._id))
      .order("desc")
      .take(SHOWN);
    const shown = [];
    for (const video of videos) {
      let made = 0;
      if (video.status === "working") {
        for (const take of video.takes) {
          if ((await ctx.db.get(take.jobId))?.status === "done") made += 1;
        }
      }
      const item = video.libraryItemId ? await ctx.db.get(video.libraryItemId) : null;
      shown.push({
        _id: video._id,
        _creationTime: video._creationTime,
        title: video.title,
        chapterId: video.chapterId ?? null,
        aspect: video.aspect,
        status: video.status,
        total: video.takes.length,
        made: video.status === "working" ? made : video.takes.length,
        joining: video.status === "working" && !!video.joinJobId,
        skipped: video.skipped,
        plain: video.plain,
        error: video.error ?? null,
        file: item ? { _id: item._id, shortId: item.shortId, title: item.title } : null,
        finishedAt: video.finishedAt ?? null,
      });
    }
    return shown;
  },
});

/** What `keep` needs: the video, and where the team keeps its files. */
export const toKeep = internalQuery({
  args: { videoId: v.id("storyboardVideos") },
  handler: async (ctx, args) => {
    const video = await ctx.db.get(args.videoId);
    if (!video || video.status !== "working" || !video.url) return null;
    // The connection that keeps the team's files, as Files and the Library read them.
    return { video, connection: await storageConnection(ctx, video.organizationId) };
  },
});

/**
 * Copies the finished video into the team's folder, under Finished/Storyboard/, so it shows
 * in Files with a readable name. Left where it was made when it cannot be copied; it is
 * still added to Files by its link.
 */
export const keep = internalAction({
  args: { videoId: v.id("storyboardVideos") },
  handler: async (ctx, args) => {
    const found = await ctx.runQuery(internal.storyboards.storyboardVideos.toKeep, args);
    if (!found) return;
    const { video, connection } = found;
    let key: string | null = null;
    if (connection?.storage?.endpoint) {
      try {
        const config = await bucketOf(connection);
        const address = {
          endpoint: connection.storage.endpoint,
          bucket: connection.storage.bucket,
          ...(connection.storage.publicUrl ? { publicUrl: connection.storage.publicUrl } : {}),
        };
        const from = keyOfUrl(address, video.url!);
        if (from !== null && !from.startsWith("teams/")) {
          const taken = new Set(
            (await listObjects(config, FOLDER, 1)).map((one) => one.key.slice(FOLDER.length)),
          );
          const plain = video.title.replace(/[/\\]/g, "-");
          const name = freeName(`${nameProblem(plain) ? "Storyboard" : plain}.mp4`, (candidate) =>
            taken.has(candidate),
          );
          await copyObject({ ...config, root: "" }, from, `${config.root}${FOLDER}${name}`);
          key = `${FOLDER}${name}`;
        } else if (from !== null && from.startsWith(config.root)) {
          key = from.slice(config.root.length);
        }
      } catch {
        key = null;
      }
    }
    await ctx.runMutation(internal.storyboards.storyboardVideos.finish, {
      videoId: video._id,
      ...(key ? { key } : {}),
    });
  },
});

/** Adds the finished video to Files and marks it made. */
export const finish = internalMutation({
  args: { videoId: v.id("storyboardVideos"), key: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const video = await ctx.db.get(args.videoId);
    if (!video || video.status !== "working" || !video.url) return;
    const board = await ctx.db.get(video.storyboardId);
    const project = board?.projectId ? await ctx.db.get(board.projectId) : null;
    const libraryItemId = await addLibraryItem(ctx, {
      organizationId: video.organizationId,
      kind: "video",
      source: "automation",
      title: video.title,
      ...(args.key ? { key: args.key } : { url: video.url }),
      automationName: "Storyboard",
      ...(board?.libraryItemId ? { parentId: board.libraryItemId } : {}),
      ...(project?.clientId ? { clientId: project.clientId } : {}),
      createdBy: null,
    });
    await ctx.db.patch(video._id, { status: "done", libraryItemId, finishedAt: Date.now() });
  },
});
