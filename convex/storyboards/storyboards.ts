import { v } from "convex/values";

import { internal } from "../_generated/api";
import { backgroundPool } from "../lib/pools";
import { action, internalMutation, internalQuery, mutation, query } from "../_generated/server";
import { isMember, MANAGER_ROLES, requireMember } from "../lib/teamAuthz";
import { deleteBoard } from "../lib/storyboards";
import {
  cleanParts,
  LIMITS,
  type Part,
  partsForScene,
  readSceneAnswer,
  type Scene,
  writeScript,
} from "../lib/storyboard";
import { cutValidator, sceneValidator, takePartValidator } from "../tables/validators";
import {
  fail,
  aspectValidator,
  cleanText,
  cleanFile,
  cleanCuts,
  boardOf,
  draftOf,
  chaptersOf,
  takesOf,
  chapterTakes,
  loadBoard,
  loadChapter,
  loadTake,
  touch,
  renumber,
  fillBoard,
  layOut,
  readForProject,
  written,
  writeProjectBoard,
  writeArgs,
} from "../lib/storyboards/board";
import { draftable, writeDraft, gatherDraft } from "../lib/storyboards/drafts";
import { askForScenes, sceneQuestionFor } from "../lib/storyboards/scenes";

/** A project's storyboard, laid out. Null when the project has none yet. */
export const get = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.projectId);
    if (!project || !(await isMember(ctx, project.organizationId))) return null;
    const { role } = await requireMember(ctx, project.organizationId);
    const board = await boardOf(ctx, project._id);
    if (!board) return null;
    return await layOut(ctx, board, role);
  },
});

/** The storyboard drafted from an upload, laid out. Null while there is none. */
export const forUpload = query({
  args: { libraryItemId: v.id("libraryItems") },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.libraryItemId);
    if (!item || !(await isMember(ctx, item.organizationId))) return null;
    const { role } = await requireMember(ctx, item.organizationId);
    const board = await draftOf(ctx, item._id);
    if (!board) return null;
    return await layOut(ctx, board, role);
  },
});

/** The storyboard as text, to read, copy or edit all at once. */
export const script = query({
  args: { storyboardId: v.id("storyboards") },
  handler: async (ctx, args) => {
    const board = await ctx.db.get(args.storyboardId);
    if (!board || !(await isMember(ctx, board.organizationId))) return null;
    const chapters = await chaptersOf(ctx, board._id);
    const takes = await takesOf(ctx, board._id);
    return writeScript({
      chapters: chapters.map((chapter) => ({
        title: chapter.title,
        takes: takes
          .filter((take) => take.chapterId === chapter._id)
          .map((take) => ({ line: take.line, scene: take.scene as Scene, parts: take.parts })),
      })),
    });
  },
});

/** Starts a project's storyboard, from a script when one is given, else one empty chapter. */
export const create = mutation({
  args: {
    projectId: v.id("projects"),
    script: v.optional(v.string()),
    aspect: v.optional(aspectValidator),
    source: v.optional(v.string()),
    cuts: v.optional(v.array(cutValidator)),
  },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.projectId);
    if (!project) return fail("not_found", "That project is gone.");
    await requireMember(ctx, project.organizationId);
    if (await boardOf(ctx, project._id)) fail("exists", "This project has a storyboard already.");
    const source = args.source?.trim().replace(/\s+/g, " ").slice(0, LIMITS.source);
    const storyboardId = await ctx.db.insert("storyboards", {
      organizationId: project.organizationId,
      projectId: project._id,
      aspect: args.aspect ?? "16:9",
      ...(source ? { source } : {}),
      cuts: cleanCuts(args.cuts ?? []),
      updatedAt: Date.now(),
    });
    const board = (await ctx.db.get(storyboardId))!;
    if (args.script?.trim()) {
      await fillBoard(ctx, board, args.script);
    } else {
      await ctx.db.insert("storyboardChapters", {
        storyboardId,
        organizationId: project.organizationId,
        title: "Chapter 1",
        order: 0,
      });
    }
    await ctx.db.patch(project._id, { updatedAt: Date.now() });
    return storyboardId;
  },
});

/** Replaces every chapter and take with the ones in a script, keeping files of same lines. */
export const writeFromScript = mutation({
  args: { storyboardId: v.id("storyboards"), script: v.string() },
  handler: async (ctx, args) => {
    const { board } = await loadBoard(ctx, args.storyboardId);
    return await fillBoard(ctx, board, args.script);
  },
});

export const forProject = query({
  args: { projectId: v.id("projects") },
  handler: (ctx, args) => readForProject(ctx, args.projectId),
});

/** `forProject` for an MCP client, as the person it signed in as. */
export const forProjectAs = internalQuery({
  args: { organizationId: v.string(), userId: v.string(), projectId: v.string() },
  handler: (ctx, { projectId, ...as }) =>
    readForProject(ctx, ctx.db.normalizeId("projects", projectId), as),
});

export const writeForProject = mutation({
  args: { projectId: v.id("projects"), ...writeArgs },
  returns: written,
  handler: (ctx, { projectId, ...args }) => writeProjectBoard(ctx, projectId, args),
});

/** `writeForProject` for an MCP client, as the person it signed in as. */
export const writeForProjectAs = internalMutation({
  args: { organizationId: v.string(), userId: v.string(), projectId: v.string(), ...writeArgs },
  returns: written,
  handler: (ctx, { organizationId, userId, projectId, ...args }) =>
    writeProjectBoard(ctx, ctx.db.normalizeId("projects", projectId), args, {
      organizationId,
      userId,
    }),
});

/** Changes the storyboard's shape, where its lines came from, or the cuts made from it. */
export const setDetails = mutation({
  args: {
    storyboardId: v.id("storyboards"),
    aspect: v.optional(aspectValidator),
    source: v.optional(v.union(v.null(), v.string())),
    cuts: v.optional(v.array(cutValidator)),
  },
  handler: async (ctx, args) => {
    const { board } = await loadBoard(ctx, args.storyboardId);
    const source =
      args.source === undefined
        ? board.source
        : args.source?.trim().replace(/\s+/g, " ").slice(0, LIMITS.source) || undefined;
    await ctx.db.patch(board._id, {
      ...(args.aspect ? { aspect: args.aspect } : {}),
      ...(args.cuts ? { cuts: cleanCuts(args.cuts) } : {}),
      source,
      updatedAt: Date.now(),
    });
  },
});

/** Adds a cut to the end of the storyboard's list. */
export const addCut = mutation({
  args: { storyboardId: v.id("storyboards"), what: v.string(), where: v.string() },
  handler: async (ctx, args) => {
    const { board } = await loadBoard(ctx, args.storyboardId);
    const [cut] = cleanCuts([{ what: args.what, where: args.where }]);
    if (!cut) return fail("invalid_input", "Name the cut.");
    await ctx.db.patch(board._id, {
      cuts: cleanCuts([...board.cuts, cut]),
      updatedAt: Date.now(),
    });
  },
});

/** Takes the cut at a place in the list off it. */
export const removeCut = mutation({
  args: { storyboardId: v.id("storyboards"), index: v.number() },
  handler: async (ctx, args) => {
    const { board } = await loadBoard(ctx, args.storyboardId);
    await ctx.db.patch(board._id, {
      cuts: board.cuts.filter((_, at) => at !== args.index),
      updatedAt: Date.now(),
    });
  },
});

/** Deletes the storyboard with its chapters and takes. The project and its slots stay. */
export const remove = mutation({
  args: { storyboardId: v.id("storyboards") },
  handler: async (ctx, args) => {
    const board = await ctx.db.get(args.storyboardId);
    if (!board) return;
    await requireMember(ctx, board.organizationId, MANAGER_ROLES);
    await deleteBoard(ctx, board);
  },
});

export const addChapter = mutation({
  args: { storyboardId: v.id("storyboards"), title: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { board } = await loadBoard(ctx, args.storyboardId);
    const chapters = await chaptersOf(ctx, board._id);
    if (chapters.length >= LIMITS.chapters) {
      fail("limit", `A storyboard can have up to ${LIMITS.chapters} chapters.`);
    }
    const title = args.title?.trim()
      ? cleanText(args.title, LIMITS.title, "Give the chapter a name.")
      : `Chapter ${chapters.length + 1}`;
    await touch(ctx, board._id);
    return await ctx.db.insert("storyboardChapters", {
      storyboardId: board._id,
      organizationId: board.organizationId,
      title,
      order: (chapters.at(-1)?.order ?? -1) + 1,
    });
  },
});

export const renameChapter = mutation({
  args: { chapterId: v.id("storyboardChapters"), title: v.string() },
  handler: async (ctx, args) => {
    const chapter = await loadChapter(ctx, args.chapterId);
    await ctx.db.patch(chapter._id, {
      title: cleanText(args.title, LIMITS.title, "Give the chapter a name."),
    });
    await touch(ctx, chapter.storyboardId);
  },
});

/** Moves a chapter one place up or down. */
export const moveChapter = mutation({
  args: {
    chapterId: v.id("storyboardChapters"),
    direction: v.union(v.literal("up"), v.literal("down")),
  },
  handler: async (ctx, args) => {
    const chapter = await loadChapter(ctx, args.chapterId);
    const chapters = await chaptersOf(ctx, chapter.storyboardId);
    const at = chapters.findIndex((entry) => entry._id === chapter._id);
    const to = args.direction === "up" ? at - 1 : at + 1;
    if (to < 0 || to >= chapters.length) return;
    [chapters[at], chapters[to]] = [chapters[to], chapters[at]];
    for (const [index, entry] of chapters.entries()) {
      if (entry.order !== index) await ctx.db.patch(entry._id, { order: index });
    }
    await touch(ctx, chapter.storyboardId);
  },
});

/** Deletes a chapter and its takes. The last chapter stays, emptied, so there is a place to write. */
export const removeChapter = mutation({
  args: { chapterId: v.id("storyboardChapters") },
  handler: async (ctx, args) => {
    const chapter = await ctx.db.get(args.chapterId);
    if (!chapter) return;
    await requireMember(ctx, chapter.organizationId);
    const chapters = await chaptersOf(ctx, chapter.storyboardId);
    if (chapters.length <= 1) fail("last", "A storyboard keeps at least one chapter.");
    for (const take of await chapterTakes(ctx, chapter._id)) await ctx.db.delete(take._id);
    await ctx.db.delete(chapter._id);
    await touch(ctx, chapter.storyboardId);
  },
});

/** Adds a take to a chapter, after the one given or at the end. */
export const addTake = mutation({
  args: {
    chapterId: v.id("storyboardChapters"),
    line: v.string(),
    scene: v.optional(sceneValidator),
    parts: v.optional(v.array(takePartValidator)),
    afterTakeId: v.optional(v.id("storyboardTakes")),
  },
  handler: async (ctx, args) => {
    const chapter = await loadChapter(ctx, args.chapterId);
    const all = await takesOf(ctx, chapter.storyboardId);
    if (all.length >= LIMITS.takes)
      fail("limit", `A storyboard can have up to ${LIMITS.takes} takes.`);
    const line = cleanText(args.line, LIMITS.line, "Write the line for the take.");
    const parts = cleanParts(args.parts ?? ["you"]);
    const here = await chapterTakes(ctx, chapter._id);
    const at = args.afterTakeId
      ? here.findIndex((take) => take._id === args.afterTakeId) + 1
      : here.length;
    const takeId = await ctx.db.insert("storyboardTakes", {
      storyboardId: chapter.storyboardId,
      chapterId: chapter._id,
      organizationId: chapter.organizationId,
      order: at - 0.5,
      line,
      scene: args.scene ?? (parts.includes("you") ? "full" : "graphic"),
      parts,
      files: {},
    });
    await renumber(ctx, await chapterTakes(ctx, chapter._id));
    await touch(ctx, chapter.storyboardId);
    return takeId;
  },
});

/** Changes what a take says, the scene it is in, or the parts that go into it. */
export const updateTake = mutation({
  args: {
    takeId: v.id("storyboardTakes"),
    line: v.optional(v.string()),
    scene: v.optional(sceneValidator),
    parts: v.optional(v.array(takePartValidator)),
  },
  handler: async (ctx, args) => {
    const take = await loadTake(ctx, args.takeId);
    const parts = args.parts ? cleanParts(args.parts) : take.parts;
    // A part taken off drops its file too, so a status never counts a file nobody uses.
    const files = Object.fromEntries(
      Object.entries(take.files).filter(([part]) => parts.includes(part as Part)),
    );
    await ctx.db.patch(take._id, {
      ...(args.line !== undefined
        ? { line: cleanText(args.line, LIMITS.line, "Write the line for the take.") }
        : {}),
      ...(args.scene ? { scene: args.scene } : {}),
      parts,
      files,
    });
    await touch(ctx, take.storyboardId);
  },
});

/** Puts a file into one part of a take, or takes it out with null. */
export const setTakeFile = mutation({
  args: {
    takeId: v.id("storyboardTakes"),
    part: takePartValidator,
    url: v.union(v.null(), v.string()),
  },
  handler: async (ctx, args) => {
    const take = await loadTake(ctx, args.takeId);
    if (!take.parts.includes(args.part)) {
      fail("invalid_input", "This take does not use that part. Add it to the take first.");
    }
    const files = { ...take.files };
    if (args.url === null) delete files[args.part];
    else files[args.part] = cleanFile(args.url);
    await ctx.db.patch(take._id, { files });
    await touch(ctx, take.storyboardId);
  },
});

/** Moves a take one place up or down, into the chapter before or after at either end. */
export const moveTake = mutation({
  args: {
    takeId: v.id("storyboardTakes"),
    direction: v.union(v.literal("up"), v.literal("down")),
  },
  handler: async (ctx, args) => {
    const take = await loadTake(ctx, args.takeId);
    const here = await chapterTakes(ctx, take.chapterId);
    const at = here.findIndex((entry) => entry._id === take._id);
    const to = args.direction === "up" ? at - 1 : at + 1;
    if (to >= 0 && to < here.length) {
      [here[at], here[to]] = [here[to], here[at]];
      await renumber(ctx, here);
    } else {
      const chapters = await chaptersOf(ctx, take.storyboardId);
      const index = chapters.findIndex((chapter) => chapter._id === take.chapterId);
      const next = chapters[args.direction === "up" ? index - 1 : index + 1];
      if (!next) return;
      const there = await chapterTakes(ctx, next._id);
      await ctx.db.patch(take._id, {
        chapterId: next._id,
        order: args.direction === "up" ? there.length : -1,
      });
      await renumber(ctx, await chapterTakes(ctx, next._id));
      await renumber(ctx, await chapterTakes(ctx, take.chapterId));
    }
    await touch(ctx, take.storyboardId);
  },
});

export const removeTake = mutation({
  args: { takeId: v.id("storyboardTakes") },
  handler: async (ctx, args) => {
    const take = await ctx.db.get(args.takeId);
    if (!take) return;
    await requireMember(ctx, take.organizationId);
    await ctx.db.delete(take._id);
    await renumber(ctx, await chapterTakes(ctx, take.chapterId));
    await touch(ctx, take.storyboardId);
  },
});

/**
 * Drafts the storyboard of an upload once its transcript is in. An upload that has a
 * draft already keeps it, so nothing the team changed in it is lost.
 */
export const draftForUpload = internalMutation({
  args: { itemId: v.id("libraryItems") },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.itemId);
    if (!item || !draftable(item)) return null;
    if (await draftOf(ctx, item._id)) return null;
    return await writeDraft(ctx, item);
  },
});

/** Drafts the upload's storyboard again from its transcript, in place of the one there. */
export const draftAgain = mutation({
  args: { libraryItemId: v.id("libraryItems") },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.libraryItemId);
    if (!item) return fail("not_found", "That file is gone.");
    await requireMember(ctx, item.organizationId);
    if (!draftable(item)) fail("not_ready", "The file needs its transcript first.");
    const before = await draftOf(ctx, item._id);
    if (before) await deleteBoard(ctx, before);
    const storyboardId = await writeDraft(ctx, item);
    if (!storyboardId) fail("empty", "Nothing is said in this file, so there are no lines.");
    return storyboardId;
  },
});

const DRAFT_CATCH_UP = 50;

/**
 * Drafts a storyboard for each upload with a transcript and no draft yet, such as ones
 * transcribed before every upload got one. Safe to call on every visit.
 */
export const catchUpDrafts = mutation({
  args: { organizationId: v.string() },
  returns: v.number(),
  handler: async (ctx, args): Promise<number> => {
    await requireMember(ctx, args.organizationId);
    const boards = await ctx.db
      .query("storyboards")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(2000);
    const drafted = new Set(boards.map((board) => board.libraryItemId).filter(Boolean));
    const items = await ctx.db
      .query("libraryItems")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(500);
    const waiting = items
      .filter((item) => draftable(item) && !drafted.has(item._id))
      .slice(0, DRAFT_CATCH_UP);
    for (const item of waiting) {
      await backgroundPool.enqueueMutation(ctx, internal.storyboards.storyboards.draftForUpload, {
        itemId: item._id,
      });
    }
    return waiting.length;
  },
});

/** The team's uploads that have a drafted storyboard, newest first, to gather into a project. */
export const uploadDrafts = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    if (!(await isMember(ctx, args.organizationId))) return [];
    const boards = await ctx.db
      .query("storyboards")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(2000);
    const drafts = [];
    for (const board of boards) {
      if (!board.libraryItemId) continue;
      const item = await ctx.db.get(board.libraryItemId);
      if (!item) continue;
      drafts.push({
        storyboardId: board._id,
        libraryItemId: item._id,
        shortId: item.shortId,
        title: item.title,
        duration: item.details?.duration ?? null,
      });
      if (drafts.length >= 200) break;
    }
    return drafts;
  },
});

export const gatherUploadDraft = mutation({
  args: { projectId: v.id("projects"), libraryItemId: v.id("libraryItems") },
  returns: v.object({ chapters: v.number(), takes: v.number() }),
  handler: (ctx, args) => gatherDraft(ctx, args.projectId, args.libraryItemId),
});

/** `gatherUploadDraft` for an MCP client, as the person it signed in as. */
export const gatherUploadDraftAs = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    projectId: v.string(),
    libraryItemId: v.id("libraryItems"),
  },
  returns: v.object({ chapters: v.number(), takes: v.number() }),
  handler: (ctx, { organizationId, userId, projectId, libraryItemId }) =>
    gatherDraft(ctx, ctx.db.normalizeId("projects", projectId), libraryItemId, {
      organizationId,
      userId,
    }),
});

// Suggest scenes ----------------------------------------------------------------------------

/** What the model is asked about a storyboard: its chapters and numbered lines. */
export const sceneQuestion = internalQuery({
  args: { storyboardId: v.id("storyboards") },
  handler: (ctx, args) => sceneQuestionFor(ctx, args.storyboardId),
});

/** Puts the suggested scenes and chapter names into the storyboard. */
export const applyScenes = internalMutation({
  args: {
    storyboardId: v.id("storyboards"),
    scenes: v.array(v.object({ takeId: v.id("storyboardTakes"), scene: sceneValidator })),
    titles: v.array(v.object({ chapterId: v.id("storyboardChapters"), title: v.string() })),
  },
  handler: async (ctx, args) => {
    const { board } = await loadBoard(ctx, args.storyboardId);
    let scenes = 0;
    for (const { takeId, scene } of args.scenes) {
      const take = await ctx.db.get(takeId);
      if (!take || take.storyboardId !== board._id || take.scene === scene) continue;
      await ctx.db.patch(take._id, { scene, parts: partsForScene(scene, take.parts) });
      scenes += 1;
    }
    let titles = 0;
    for (const { chapterId, title } of args.titles) {
      const chapter = await ctx.db.get(chapterId);
      if (!chapter || chapter.storyboardId !== board._id || chapter.title === title) continue;
      await ctx.db.patch(chapter._id, { title });
      titles += 1;
    }
    await touch(ctx, board._id);
    return { scenes, titles };
  },
});

/**
 * Asks the model, once, how each line is best shown and what each chapter is called, and
 * puts its answer into the storyboard. Only when someone presses "Suggest scenes".
 */
export const suggestScenes = action({
  args: { storyboardId: v.id("storyboards") },
  returns: v.object({ scenes: v.number(), titles: v.number() }),
  handler: async (ctx, args): Promise<{ scenes: number; titles: number }> => {
    const question = await ctx.runQuery(internal.storyboards.storyboards.sceneQuestion, args);
    if (!question) return fail("not_found", "That storyboard is gone.");
    const lines = question.chapters.flatMap((chapter) => chapter.lines);
    if (lines.length === 0) return fail("empty", "Add a line first, so there is a scene to pick.");
    const answer = await askForScenes(question);
    const read = readSceneAnswer(answer, question.chapters.length, lines.length);
    return await ctx.runMutation(internal.storyboards.storyboards.applyScenes, {
      storyboardId: args.storyboardId,
      scenes: lines.flatMap(({ n, takeId }) => {
        const scene = read.scenes.get(n);
        return scene ? [{ takeId, scene }] : [];
      }),
      titles: question.chapters.flatMap((chapter, index) => {
        const title = read.titles.get(index);
        return title ? [{ chapterId: chapter._id, title }] : [];
      }),
    });
  },
});
