import { TITLE_LIMIT } from "@takewon/review-core";
import { ConvexError } from "convex/values";
import { components } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { notify } from "./alerts";
import { finishedFilesOf } from "./chain";
import { type DeliverableKind, fileKindOf, slotProblem } from "./packages";
import { CLIP_LIMIT, VERSION_LIMIT } from "./reviews";

import { toReviewChannels } from "./reviewChannels";

/** The project's review room, opened the first time a slot gets a version. */
async function roomFor(ctx: MutationCtx, project: Doc<"projects">): Promise<Doc<"reviews">> {
  const existing = project.reviewId ? await ctx.db.get(project.reviewId) : null;
  if (existing) return existing;
  const reviewId = await ctx.db.insert("reviews", {
    organizationId: project.organizationId,
    title: project.name.slice(0, TITLE_LIMIT),
    status: "open",
    createdBy: null,
  });
  await ctx.db.patch(project._id, { reviewId });
  await toReviewChannels(ctx, project.organizationId, { kind: "review_opened", reviewId });
  return (await ctx.db.get(reviewId))!;
}

/**
 * Puts a file in a slot as its next version. The slot moves to In review, the file goes to
 * the project's review room as a new version of the slot's clip (a new clip the first
 * time), a decided room opens again for the new round, and the team hears about it.
 */
export async function putInSlot(
  ctx: MutationCtx,
  deliverable: Doc<"deliverables">,
  url: string,
  by: { userId: string | null; name: string },
  /**
   * Called when the slot moves to In review, to start the automations that wait for that.
   * A run's own files go in without it, so runs cannot loop.
   */
  moved?: (slot: Doc<"deliverables">) => Promise<void>,
): Promise<void> {
  if (!/^https?:\/\//i.test(url)) {
    throw new ConvexError({ code: "invalid_input", message: "That is not a file address." });
  }
  const problem = slotProblem(deliverable.kind, url);
  if (problem) throw new ConvexError({ code: "invalid_input", message: problem });
  if (deliverable.versions.length >= VERSION_LIMIT) {
    throw new ConvexError({ code: "limit", message: "This slot has too many versions." });
  }
  const project = await ctx.db.get(deliverable.projectId);
  if (!project) throw new ConvexError({ code: "not_found", message: "That project is gone." });

  const now = Date.now();
  const version = { url, addedBy: by.userId, addedAt: now };
  const room = await roomFor(ctx, project);
  let clipId = deliverable.clipId;
  const clip = clipId ? await ctx.db.get(clipId) : null;
  if (clip && clip.reviewId === room._id) {
    await ctx.db.patch(clip._id, { versions: [...clip.versions, version].slice(-VERSION_LIMIT) });
  } else {
    const clips = await ctx.db
      .query("reviewClips")
      .withIndex("by_review", (q) => q.eq("reviewId", room._id))
      .take(CLIP_LIMIT);
    if (clips.length >= CLIP_LIMIT) {
      throw new ConvexError({
        code: "limit",
        message: "This project's review room is full. Approve or delete some clips first.",
      });
    }
    // The room's clip starts with every version the slot already had, so nothing is lost.
    clipId = await ctx.db.insert("reviewClips", {
      reviewId: room._id,
      organizationId: project.organizationId,
      title: deliverable.label.slice(0, TITLE_LIMIT),
      versions: [...deliverable.versions, version].slice(-VERSION_LIMIT),
    });
  }
  if (room.status !== "open") {
    await ctx.db.patch(room._id, {
      status: "open",
      decidedBy: undefined,
      decidedAt: undefined,
      clientVerdict: undefined,
    });
  }
  await ctx.db.patch(deliverable._id, {
    versions: [...deliverable.versions, version],
    status: "review",
    clipId,
    updatedAt: now,
  });
  await ctx.db.patch(project._id, { updatedAt: now });
  if (moved && deliverable.status !== "review") {
    const inReview = await ctx.db.get(deliverable._id);
    if (inReview) await moved(inReview);
  }

  const count = deliverable.versions.length + 1;
  await notify(ctx, {
    organizationId: project.organizationId,
    kind: "ready_for_review",
    // Everyone but the person who added it.
    ...(by.userId ? { recipients: await othersOn(ctx, project.organizationId, by.userId) } : {}),
    automationName: project.name,
    stepName: deliverable.label,
    message: `Version ${count}, added by ${by.name}`,
    retries: 0,
    reviewId: room._id,
    clipId,
    from: by.name,
  });
}

async function othersOn(ctx: MutationCtx, organizationId: string, userId: string) {
  const people = await ctx.runQuery(components.betterAuth.members.people, { organizationId });
  return people.map((person) => person.id).filter((id) => id !== userId);
}

/**
 * A new version added to a project's clip in the review room itself goes into its slot
 * too, so the slot and the room always show the same versions.
 */
export async function mirrorClipVersion(
  ctx: MutationCtx,
  clipId: Id<"reviewClips">,
  version: { url: string; addedBy: string | null; addedAt: number },
): Promise<void> {
  const deliverable = await ctx.db
    .query("deliverables")
    .withIndex("by_clip", (q) => q.eq("clipId", clipId))
    .first();
  if (!deliverable) return;
  await ctx.db.patch(deliverable._id, {
    versions: [...deliverable.versions, version],
    status: "review",
    updatedAt: version.addedAt,
  });
}

export function projectOf(project: Doc<"projects">, deliverableId?: Id<"deliverables">) {
  return {
    projectId: project._id,
    ...(deliverableId ? { deliverableId } : {}),
    ...(project.clientId ? { clientId: project.clientId } : {}),
  };
}

/** The kinds of slot a file goes in, most fitting first. */
function slotKindsFor(url: string, videos: number): DeliverableKind[] {
  const kind = fileKindOf(url);
  if (kind === "image") return ["thumbnail"];
  if (kind === "audio") return ["audio"];
  if (kind === "video") return videos > 1 ? ["short", "video"] : ["video", "short"];
  return [];
}

/**
 * The thumbnail slot that belongs to a video or short slot: the first thumbnail slot after
 * it in the list, before the next video or short. "Short 1 thumbnail" for "Short 1".
 */
export function pairedThumbnail(
  slots: Doc<"deliverables">[],
  slot: Doc<"deliverables">,
): Doc<"deliverables"> | null {
  if (slot.kind === "thumbnail") return slot;
  const after = slots.filter((other) => other.order > slot.order);
  for (const other of after) {
    if (other.kind === "thumbnail") return other;
    if (other.kind === "video" || other.kind === "short") return null;
  }
  return null;
}

/**
 * A finished run for a project hands its files to the project. A run started from one slot
 * fills only that slot's own: one file that fits it becomes its next version, such as a
 * captioned cut of the episode, and its first picture goes to the slot's own thumbnail, so
 * thumbnails made for Short 1 never land in Short 3's. Otherwise each file fills the next
 * empty slot it fits: pictures go to thumbnails, sound to the audio slot, several videos to
 * the shorts and one video to the full video first. Files with nowhere to go stay in the
 * run's outputs.
 */
export async function fillProjectSlots(ctx: MutationCtx, run: Doc<"runs">): Promise<void> {
  if (!run.projectId) return;
  const project = await ctx.db.get(run.projectId);
  if (!project || project.organizationId !== run.organizationId) return;
  const steps = await ctx.db
    .query("runSteps")
    .withIndex("by_run", (q) => q.eq("runId", run._id))
    .take(200);
  const files = finishedFilesOf(run, steps).filter((url) => /^https?:\/\//i.test(url));
  if (files.length === 0) return;
  const slots = (
    await ctx.db
      .query("deliverables")
      .withIndex("by_project", (q) => q.eq("projectId", project._id))
      .take(200)
  ).sort((a, b) => a.order - b.order);
  const by = { userId: null, name: run.automationName };
  const put = async (slot: Doc<"deliverables">, url: string) => {
    try {
      await putInSlot(ctx, slot, url, by);
      return true;
    } catch (caught) {
      // A full slot or review room keeps the file in the run's outputs; the run is fine.
      if (caught instanceof ConvexError) return false;
      throw caught;
    }
  };

  const origin = run.deliverableId ? slots.find((slot) => slot._id === run.deliverableId) : null;
  const rest = origin ? await fillFromOrigin(slots, origin, files, put) : files;
  if (rest) await fillEmptySlots(slots, rest, put);
}

type Put = (slot: Doc<"deliverables">, url: string) => Promise<boolean>;

/**
 * A run made for one slot: its first picture goes to that slot's own thumbnail (the others
 * stay in the run's outputs), and a single file that fits becomes the slot's next version.
 * Returns the files still to place, or null when nothing is left.
 */
async function fillFromOrigin(
  slots: Doc<"deliverables">[],
  origin: Doc<"deliverables">,
  files: string[],
  put: Put,
): Promise<string[] | null> {
  const pictures = files.filter((url) => fileKindOf(url) === "image");
  const thumbnail = pairedThumbnail(slots, origin);
  if (thumbnail && pictures.length > 0) await put(thumbnail, pictures[0]!);
  const rest = files.filter((url) => fileKindOf(url) !== "image");
  if (rest.length === 1 && fileKindOf(rest[0]!) && !slotProblem(origin.kind, rest[0]!)) {
    await put(origin, rest[0]!);
    return null;
  }
  return rest;
}

/** Each file fills the next empty slot it fits. */
async function fillEmptySlots(slots: Doc<"deliverables">[], files: string[], put: Put) {
  const videos = files.filter((url) => fileKindOf(url) === "video").length;
  const used = new Set<string>();
  for (const url of files) {
    for (const kind of slotKindsFor(url, videos)) {
      const empty = slots.find(
        (slot) => slot.kind === kind && slot.versions.length === 0 && !used.has(slot._id),
      );
      if (!empty) continue;
      used.add(empty._id);
      await put(empty, url);
      break;
    }
  }
}

/** A deleted review room lets go of its project, which opens a new one next time. */
export async function forgetProjectRoom(ctx: MutationCtx, reviewId: Id<"reviews">) {
  const project = await ctx.db
    .query("projects")
    .withIndex("by_review", (q) => q.eq("reviewId", reviewId))
    .first();
  if (!project) return;
  await ctx.db.patch(project._id, { reviewId: undefined });
  const slots = await ctx.db
    .query("deliverables")
    .withIndex("by_project", (q) => q.eq("projectId", project._id))
    .take(200);
  for (const slot of slots) if (slot.clipId) await ctx.db.patch(slot._id, { clipId: undefined });
}
