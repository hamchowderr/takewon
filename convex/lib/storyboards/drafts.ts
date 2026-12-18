import { clipRef, draftStoryboard, timeRangeOf } from "@takewon/automation-core";

import type { Doc, Id } from "../../_generated/dataModel";
import { type MutationCtx } from "../../_generated/server";
import { memberOrCaller, type TeamCaller } from "../authz";
import { spokenIn } from "../spoken";
import { ASPECTS, LIMITS } from "../storyboard";
import { fail, boardOf, draftOf, chaptersOf, takesOf, touch } from "./board";

// Drafts made from uploads ---------------------------------------------------------------

function aspectOf(item: Doc<"libraryItems">): (typeof ASPECTS)[number] {
  const width = item.details?.width;
  const height = item.details?.height;
  if (!width || !height) return "16:9";
  const ratio = width / height;
  if (ratio < 0.7) return "9:16";
  if (ratio < 0.9) return "4:5";
  if (ratio < 1.2) return "1:1";
  return "16:9";
}

/** The clip of an upload from `start` to `end`: a pointer to the upload, or its link. */
function clipOf(item: Doc<"libraryItems">, start: number, end: number): string | null {
  if (item.uploadId) return clipRef(item.uploadId, start, end);
  if (item.url && /^https?:\/\/\S+$/.test(item.url) && !timeRangeOf(item.url)) {
    const round = (value: number) => Math.round(value * 1000) / 1000;
    return `${item.url}#t=${round(start)},${round(end)}`;
  }
  return null;
}

export const draftable = (item: Doc<"libraryItems">) =>
  item.source === "upload" &&
  (item.kind === "video" || item.kind === "audio") &&
  item.transcript?.status === "ready";

/** Writes an upload's draft: a line for every sentence, each with its clip, Full Screen. */
export async function writeDraft(ctx: MutationCtx, item: Doc<"libraryItems">) {
  const draft = draftStoryboard(await spokenIn(ctx, item._id), item.details?.duration);
  if (draft.chapters.length === 0) return null;
  const storyboardId = await ctx.db.insert("storyboards", {
    organizationId: item.organizationId,
    libraryItemId: item._id,
    aspect: aspectOf(item),
    source: `Drafted from ${item.title}`.slice(0, LIMITS.source),
    cuts: [],
    updatedAt: Date.now(),
  });
  for (const [order, chapter] of draft.chapters.entries()) {
    const chapterId = await ctx.db.insert("storyboardChapters", {
      storyboardId,
      organizationId: item.organizationId,
      title: chapter.title,
      order,
    });
    for (const [index, take] of chapter.takes.entries()) {
      const clip = clipOf(item, take.start, take.end);
      await ctx.db.insert("storyboardTakes", {
        storyboardId,
        chapterId,
        organizationId: item.organizationId,
        order: index,
        line: take.line,
        scene: "full",
        parts: ["you"],
        files: clip ? { you: clip } : {},
      });
    }
  }
  return storyboardId;
}

/**
 * Adds an upload's drafted chapters to the end of a project's storyboard, with their lines,
 * scenes and clips, starting the storyboard when the project has none yet. The upload's
 * draft stays as it is.
 */
export async function gatherDraft(
  ctx: MutationCtx,
  projectId: Id<"projects"> | null,
  libraryItemId: Id<"libraryItems"> | null,
  as?: TeamCaller,
) {
  const project = projectId ? await ctx.db.get(projectId) : null;
  if (!project) return fail("not_found", "That project is gone.");
  await memberOrCaller(ctx, project.organizationId, as);
  const item = libraryItemId ? await ctx.db.get(libraryItemId) : null;
  if (!item || item.organizationId !== project.organizationId) {
    return fail("not_found", "That upload is gone.");
  }
  const draft = await draftOf(ctx, item._id);
  if (!draft) return fail("not_ready", "That upload has no storyboard draft yet.");
  const fromChapters = await chaptersOf(ctx, draft._id);
  const fromTakes = await takesOf(ctx, draft._id);

  let board = await boardOf(ctx, project._id);
  if (!board) {
    const storyboardId = await ctx.db.insert("storyboards", {
      organizationId: project.organizationId,
      projectId: project._id,
      aspect: draft.aspect,
      source: `Gathered from ${item.title}`.slice(0, LIMITS.source),
      cuts: [],
      updatedAt: Date.now(),
    });
    board = (await ctx.db.get(storyboardId))!;
  }
  const chapters = await chaptersOf(ctx, board._id);
  const takes = await takesOf(ctx, board._id);
  // A storyboard just started has one empty chapter to write in; the draft takes its place.
  const empty = chapters.filter((chapter) => !takes.some((take) => take.chapterId === chapter._id));
  const keptChapters = chapters.length - (takes.length === 0 ? empty.length : 0);
  if (keptChapters + fromChapters.length > LIMITS.chapters) {
    fail("limit", `A storyboard can have up to ${LIMITS.chapters} chapters.`);
  }
  if (takes.length + fromTakes.length > LIMITS.takes) {
    fail("limit", `A storyboard can have up to ${LIMITS.takes} takes.`);
  }
  if (takes.length === 0) for (const chapter of empty) await ctx.db.delete(chapter._id);
  let order = takes.length === 0 ? 0 : (chapters.at(-1)?.order ?? -1) + 1;
  for (const chapter of fromChapters) {
    const chapterId = await ctx.db.insert("storyboardChapters", {
      storyboardId: board._id,
      organizationId: board.organizationId,
      title: chapter.title,
      order: order++,
    });
    for (const take of fromTakes.filter((one) => one.chapterId === chapter._id)) {
      await ctx.db.insert("storyboardTakes", {
        storyboardId: board._id,
        chapterId,
        organizationId: board.organizationId,
        order: take.order,
        line: take.line,
        scene: take.scene,
        parts: take.parts,
        files: take.files,
      });
    }
  }
  await touch(ctx, board._id);
  await ctx.db.patch(project._id, { updatedAt: Date.now() });
  return { chapters: fromChapters.length, takes: fromTakes.length };
}
