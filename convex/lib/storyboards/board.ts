import { readClipRef, readUploadRef } from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "../../_generated/dataModel";
import { type MutationCtx, type QueryCtx } from "../../_generated/server";
import {
  MANAGER_ROLES,
  memberOrCaller,
  requireMember,
  type TeamCaller,
  type TeamRole,
} from "../authz";
import {
  aboutLength,
  ASPECTS,
  LIMITS,
  type Part,
  PARTS,
  readScript,
  type Scene,
  secondsFor,
  statusOf,
  type TakeFiles,
  writeScript,
} from "../storyboard";

export const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

export const aspectValidator = v.union(...ASPECTS.map((aspect) => v.literal(aspect)));

export function cleanText(text: string, limit: number, empty: string): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  if (!trimmed) fail("invalid_input", empty);
  if (trimmed.length > limit) fail("invalid_input", `Keep it to ${limit} letters.`);
  return trimmed;
}

/** A file for a take: a web address, or a pointer to one of the team's uploads or part of one. */
export function cleanFile(url: string): string {
  const trimmed = url.trim();
  if (readUploadRef(trimmed) || readClipRef(trimmed) || /^https?:\/\/\S+$/.test(trimmed)) {
    return trimmed;
  }
  return fail("invalid_input", "That is not a file link.");
}

export function cleanCuts(cuts: { what: string; where: string }[]) {
  if (cuts.length > LIMITS.cuts) fail("limit", `A storyboard can list up to ${LIMITS.cuts} cuts.`);
  return cuts
    .map((cut) => ({
      what: cut.what.trim().replace(/\s+/g, " ").slice(0, LIMITS.cutText),
      where: cut.where.trim().replace(/\s+/g, " ").slice(0, LIMITS.cutText),
    }))
    .filter((cut) => cut.what);
}

export async function boardOf(ctx: QueryCtx, projectId: Id<"projects">) {
  return await ctx.db
    .query("storyboards")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .unique();
}

export async function draftOf(ctx: QueryCtx, libraryItemId: Id<"libraryItems">) {
  return await ctx.db
    .query("storyboards")
    .withIndex("by_library_item", (q) => q.eq("libraryItemId", libraryItemId))
    .unique();
}

export async function chaptersOf(ctx: QueryCtx, storyboardId: Id<"storyboards">) {
  const chapters = await ctx.db
    .query("storyboardChapters")
    .withIndex("by_storyboard", (q) => q.eq("storyboardId", storyboardId))
    .take(LIMITS.chapters + 10);
  return chapters.sort((a, b) => a.order - b.order);
}

export async function takesOf(ctx: QueryCtx, storyboardId: Id<"storyboards">) {
  const takes = await ctx.db
    .query("storyboardTakes")
    .withIndex("by_storyboard", (q) => q.eq("storyboardId", storyboardId))
    .take(LIMITS.takes + 50);
  return takes.sort((a, b) => a.order - b.order);
}

export async function chapterTakes(ctx: QueryCtx, chapterId: Id<"storyboardChapters">) {
  const takes = await ctx.db
    .query("storyboardTakes")
    .withIndex("by_chapter", (q) => q.eq("chapterId", chapterId))
    .take(LIMITS.takes + 50);
  return takes.sort((a, b) => a.order - b.order);
}

export async function loadBoard(ctx: MutationCtx, storyboardId: Id<"storyboards">) {
  const board = await ctx.db.get(storyboardId);
  if (!board) return fail("not_found", "That storyboard is gone.");
  const member = await requireMember(ctx, board.organizationId);
  return { board, ...member };
}

export async function loadChapter(ctx: MutationCtx, chapterId: Id<"storyboardChapters">) {
  const chapter = await ctx.db.get(chapterId);
  if (!chapter) return fail("not_found", "That chapter is gone.");
  await requireMember(ctx, chapter.organizationId);
  return chapter;
}

export async function loadTake(ctx: MutationCtx, takeId: Id<"storyboardTakes">) {
  const take = await ctx.db.get(takeId);
  if (!take) return fail("not_found", "That take is gone.");
  await requireMember(ctx, take.organizationId);
  return take;
}

export const touch = (ctx: MutationCtx, storyboardId: Id<"storyboards">) =>
  ctx.db.patch(storyboardId, { updatedAt: Date.now() });

/** Numbers a chapter's takes 0, 1, 2… in the order given. */
export async function renumber(ctx: MutationCtx, takes: Doc<"storyboardTakes">[]) {
  for (const [index, take] of takes.entries()) {
    if (take.order !== index) await ctx.db.patch(take._id, { order: index });
  }
}

async function clearBoard(ctx: MutationCtx, storyboardId: Id<"storyboards">) {
  for (const take of await takesOf(ctx, storyboardId)) await ctx.db.delete(take._id);
  for (const chapter of await chaptersOf(ctx, storyboardId)) await ctx.db.delete(chapter._id);
}

/**
 * Writes a script's chapters and takes into a storyboard. A take whose line is the same as
 * one already there keeps that one's files, so editing the text never loses a take.
 */
export async function fillBoard(
  ctx: MutationCtx,
  board: Doc<"storyboards">,
  text: string,
): Promise<{ chapters: number; takes: number }> {
  const script = readScript(text);
  const total = script.chapters.reduce((sum, chapter) => sum + chapter.takes.length, 0);
  if (total === 0) fail("invalid_input", "Write at least one line for a take.");
  if (total > LIMITS.takes) fail("limit", `A storyboard can have up to ${LIMITS.takes} takes.`);
  const kept = new Map<string, TakeFiles[]>();
  for (const take of await takesOf(ctx, board._id)) {
    const files = Object.fromEntries(
      Object.entries(take.files).filter(([, url]) => url),
    ) as TakeFiles;
    if (Object.keys(files).length === 0) continue;
    kept.set(take.line, [...(kept.get(take.line) ?? []), files]);
  }
  await clearBoard(ctx, board._id);
  for (const [order, chapter] of script.chapters.entries()) {
    const chapterId = await ctx.db.insert("storyboardChapters", {
      storyboardId: board._id,
      organizationId: board.organizationId,
      title: chapter.title,
      order,
    });
    for (const [index, take] of chapter.takes.entries()) {
      const before = kept.get(take.line)?.shift() ?? {};
      const files = Object.fromEntries(
        Object.entries(before).filter(([part]) => take.parts.includes(part as Part)),
      );
      await ctx.db.insert("storyboardTakes", {
        storyboardId: board._id,
        chapterId,
        organizationId: board.organizationId,
        order: index,
        line: take.line,
        scene: take.scene,
        parts: take.parts,
        files,
      });
    }
  }
  await touch(ctx, board._id);
  return { chapters: script.chapters.length, takes: total };
}

/**
 * A storyboard with its chapters, their takes numbered through the whole video, and where
 * each take stands.
 */
export async function layOut(ctx: QueryCtx, board: Doc<"storyboards">, role: TeamRole) {
  const chapters = await chaptersOf(ctx, board._id);
  const takes = await takesOf(ctx, board._id);
  let number = 0;
  const totals = Object.fromEntries(PARTS.map(({ part }) => [part, { done: 0, all: 0 }])) as Record<
    Part,
    { done: number; all: number }
  >;
  const laidOut = chapters.map((chapter) => {
    const here = takes.filter((take) => take.chapterId === chapter._id);
    const rows = here.map((take) => {
      number += 1;
      const files = take.files as TakeFiles;
      for (const part of take.parts) {
        totals[part].all += 1;
        if (files[part]) totals[part].done += 1;
      }
      return {
        _id: take._id,
        number,
        line: take.line,
        scene: take.scene,
        parts: take.parts,
        files,
        status: statusOf(take.parts, files),
      };
    });
    const needs = Object.fromEntries(
      PARTS.map(({ part }) => [part, here.filter((take) => take.parts.includes(part)).length]),
    ) as Record<Part, number>;
    return {
      _id: chapter._id,
      title: chapter.title,
      takes: rows,
      needs,
      seconds: secondsFor(here.map((take) => take.line)),
      ready: rows.length > 0 && rows.every((row) => row.status.tone === "done"),
    };
  });
  const seconds = secondsFor(takes.map((take) => take.line));
  return {
    _id: board._id,
    organizationId: board.organizationId,
    projectId: board.projectId ?? null,
    libraryItemId: board.libraryItemId ?? null,
    aspect: board.aspect,
    source: board.source ?? null,
    cuts: board.cuts,
    chapters: laidOut,
    takeCount: takes.length,
    seconds,
    length: aboutLength(seconds),
    totals,
    canDelete: MANAGER_ROLES.includes(role),
    updatedAt: board.updatedAt,
  };
}

/**
 * A project's storyboard as the agent and MCP clients read it: the script text in the form
 * `readScript` reads, and each take's number, line, scene and where it stands.
 */
export async function readForProject(
  ctx: QueryCtx,
  projectId: Id<"projects"> | null,
  as?: TeamCaller,
) {
  const project = projectId ? await ctx.db.get(projectId) : null;
  if (!project) return fail("not_found", "That project is gone.");
  const { role } = await memberOrCaller(ctx, project.organizationId, as);
  const board = await boardOf(ctx, project._id);
  if (!board) return { project: project.name, storyboard: null };
  const laidOut = await layOut(ctx, board, role);
  const chapters = await chaptersOf(ctx, board._id);
  const takes = await takesOf(ctx, board._id);
  return {
    project: project.name,
    storyboard: {
      storyboardId: board._id,
      aspect: board.aspect,
      length: laidOut.length,
      script: writeScript({
        chapters: chapters.map((chapter) => ({
          title: chapter.title,
          takes: takes
            .filter((take) => take.chapterId === chapter._id)
            .map((take) => ({ line: take.line, scene: take.scene as Scene, parts: take.parts })),
        })),
      }),
      chapters: laidOut.chapters.map((chapter) => ({
        chapterId: chapter._id,
        title: chapter.title,
        takes: chapter.takes.map((take) => ({
          number: take.number,
          line: take.line,
          scene: take.scene,
          status: take.status.label,
        })),
      })),
    },
  };
}

/**
 * Writes a project's storyboard from a script, starting it when the project has none and
 * otherwise replacing its chapters and takes (lines said the same keep their files).
 */
export const writeArgs = {
  script: v.string(),
  aspect: v.optional(aspectValidator),
  source: v.optional(v.string()),
};
export const written = v.object({
  storyboardId: v.id("storyboards"),
  chapters: v.number(),
  takes: v.number(),
  started: v.boolean(),
});

export async function writeProjectBoard(
  ctx: MutationCtx,
  projectId: Id<"projects"> | null,
  args: { script: string; aspect?: Doc<"storyboards">["aspect"]; source?: string },
  as?: TeamCaller,
) {
  const project = projectId ? await ctx.db.get(projectId) : null;
  if (!project) return fail("not_found", "That project is gone.");
  await memberOrCaller(ctx, project.organizationId, as);
  const source = args.source?.trim().replace(/\s+/g, " ").slice(0, LIMITS.source);
  let board = await boardOf(ctx, project._id);
  const started = !board;
  if (!board) {
    const storyboardId = await ctx.db.insert("storyboards", {
      organizationId: project.organizationId,
      projectId: project._id,
      aspect: args.aspect ?? "16:9",
      ...(source ? { source } : {}),
      cuts: [],
      updatedAt: Date.now(),
    });
    board = (await ctx.db.get(storyboardId))!;
  } else if (args.aspect || source) {
    await ctx.db.patch(board._id, {
      ...(args.aspect ? { aspect: args.aspect } : {}),
      ...(source ? { source } : {}),
    });
  }
  const filled = await fillBoard(ctx, board, args.script);
  await ctx.db.patch(project._id, { updatedAt: Date.now() });
  return { storyboardId: board._id, ...filled, started };
}
