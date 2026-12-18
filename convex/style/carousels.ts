import { getNodeType, withBrand } from "@takewon/automation-core";
import {
  CAROUSEL_LAYOUT_IDS,
  CAROUSEL_STEP,
  type CarouselLayout,
  type CarouselSize,
  readSlides,
  slidesProblem,
} from "@takewon/step-catalog";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
  internalMutation,
  type MutationCtx,
  mutation,
  query,
  type QueryCtx,
} from "../_generated/server";
import { memberOrCaller, requireMember, type TeamCaller } from "../lib/teamAuthz";
import { brandOf, enqueueJob, pump } from "../lib/queue";

/**
 * Carousels in the library: a carousel's slides, PDF and zip shown together on each of
 * their file pages, its slides edited and drawn again, and new ones drawn for the agent or
 * an MCP client from slides written as text. A carousel drawn here joins the library when
 * its job is done (lib/carousel.ts onCarouselJob); one an automation drew joins with its run.
 */

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

const layoutValidator = v.union(...CAROUSEL_LAYOUT_IDS.map((id) => v.literal(id)));
const sizeValidator = v.union(v.literal("4:5"), v.literal("1:1"));

/** The settings a carousel job was sent with, read leniently. */
function settingsOf(job: Doc<"jobs">): Record<string, unknown> {
  return (job.input ?? {}) as Record<string, unknown>;
}

async function partsOf(ctx: QueryCtx, jobId: Id<"jobs">) {
  const parts = await ctx.db
    .query("libraryItems")
    .withIndex("by_carousel", (q) => q.eq("carousel.jobId", jobId))
    .take(30);
  return parts.sort((a, b) => order(a.carousel!.page) - order(b.carousel!.page));
}
// The slides in order, then the PDF, then the zip.
const order = (page: number) => (page > 0 ? page : 1000 - page);

/**
 * The carousel a library file is part of: its slides, its PDF and zip, and the slides as
 * text with the look they were drawn in, for Edit Slides. Null for any other file.
 */
export const forItem = query({
  args: { itemId: v.id("libraryItems") },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.itemId);
    if (!item?.carousel) return null;
    await requireMember(ctx, item.organizationId);
    const job = await ctx.db.get(item.carousel.jobId);
    const parts = await partsOf(ctx, item.carousel.jobId);
    const settings = job ? settingsOf(job) : {};
    const brief = (part: Doc<"libraryItems">) => ({
      _id: part._id,
      shortId: part.shortId,
      title: part.title,
      kind: part.kind,
    });
    return {
      jobId: item.carousel.jobId,
      page: item.carousel.page,
      slides: parts.filter((part) => part.carousel!.page > 0).map(brief),
      pdf: parts.find((part) => part.carousel!.page === 0)
        ? brief(parts.find((part) => part.carousel!.page === 0)!)
        : null,
      zip: parts.find((part) => part.carousel!.page === -1)
        ? brief(parts.find((part) => part.carousel!.page === -1)!)
        : null,
      // What Edit Slides starts from; missing when the job is gone.
      text: typeof settings.slides === "string" ? settings.slides : null,
      layout: (CAROUSEL_LAYOUT_IDS as readonly string[]).includes(settings.layout as string)
        ? (settings.layout as CarouselLayout)
        : "headline",
      size: (settings.size === "1:1" ? "1:1" : "4:5") as CarouselSize,
    };
  },
});

/** Queues a carousel to be drawn outside a run, and sends it on when the team has room. */
async function draw(
  ctx: MutationCtx,
  args: {
    organizationId: string;
    userId: string;
    settings: Record<string, unknown>;
    title: string;
    parentId?: Id<"libraryItems">;
    clientId?: Id<"clients">;
  },
): Promise<Id<"jobs">> {
  const problem = slidesProblem(readSlides(String(args.settings.slides ?? "")));
  if (problem) fail("invalid_input", problem);
  const queued = await enqueueJob(ctx, {
    organizationId: args.organizationId,
    stepId: CAROUSEL_STEP,
    input: args.settings,
    createdBy: args.userId,
  });
  if (!queued.ok) return fail(queued.code, queued.message);
  await ctx.db.patch(queued.jobId, {
    carouselFor: {
      title: args.title.trim().slice(0, 150) || "Carousel",
      ...(args.parentId ? { parentId: args.parentId } : {}),
      ...(args.clientId ? { clientId: args.clientId } : {}),
    },
  });
  await pump(ctx, args.organizationId);
  return queued.jobId;
}

/**
 * Edit Slides: draws a carousel again with the slides as edited, in the look picked, with
 * the brand it was drawn with. The new one joins the library beside the old, which stays.
 */
export const redraw = mutation({
  args: {
    itemId: v.id("libraryItems"),
    slides: v.string(),
    layout: layoutValidator,
    size: sizeValidator,
  },
  returns: v.id("jobs"),
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.itemId);
    if (!item?.carousel) return fail("not_found", "That carousel is no longer in the library.");
    const { userId } = await requireMember(ctx, item.organizationId);
    const job = await ctx.db.get(item.carousel.jobId);
    if (!job)
      return fail(
        "not_found",
        "What this carousel was drawn with is gone, so it cannot be drawn again.",
      );
    const title = item.title.replace(/ carousel( slides?( \d+)?)?$/, "");
    return await draw(ctx, {
      organizationId: item.organizationId,
      userId,
      settings: { ...settingsOf(job), slides: args.slides, layout: args.layout, size: args.size },
      title,
      ...(item.parentId ? { parentId: item.parentId } : {}),
      ...(item.clientId ? { clientId: item.clientId } : {}),
    });
  },
});

const makeArgs = {
  slides: v.string(),
  layout: v.optional(layoutValidator),
  size: v.optional(sizeValidator),
  title: v.optional(v.string()),
  handle: v.optional(v.string()),
  name: v.optional(v.string()),
  /** The library file it was made from, such as the episode it sums up. */
  fromItemId: v.optional(v.string()),
};

type MakeArgs = {
  slides: string;
  layout?: CarouselLayout;
  size?: CarouselSize;
  title?: string;
  handle?: string;
  name?: string;
  fromItemId?: string;
};

/** A name or handle as drawn on the slides: trimmed and at most 60 characters, or none. */
const shortText = (text: string | undefined) => text?.trim().slice(0, 60) || undefined;

/** What the carousel is drawn with: the slides, the look, the brand and who it is by. */
export function carouselSettings(
  args: MakeArgs,
  brand: Record<string, unknown>,
): Record<string, unknown> {
  const handle = shortText(args.handle);
  const name = shortText(args.name);
  return {
    slides: args.slides,
    layout: args.layout ?? "headline",
    size: args.size ?? "4:5",
    ...(typeof brand.color === "string" ? { primary: brand.color } : {}),
    ...(typeof brand.font === "string" ? { heading_font: brand.font } : {}),
    ...(typeof brand.logo === "string" ? { logo: brand.logo } : {}),
    ...(handle ? { handle } : {}),
    ...(name ? { name } : {}),
  };
}

/** The team's library file it is made from, if one is named. */
async function sourceItem(ctx: MutationCtx, organizationId: string, fromItemId?: string) {
  if (!fromItemId) return null;
  const fromId = ctx.db.normalizeId("libraryItems", fromItemId);
  const from = fromId ? await ctx.db.get(fromId) : null;
  if (!from || from.organizationId !== organizationId) {
    fail("not_found", "That file is not in the team's library.");
  }
  return from;
}

async function make(ctx: MutationCtx, organizationId: string, args: MakeArgs, as?: TeamCaller) {
  const { userId } = await memberOrCaller(ctx, organizationId, as);
  const from = await sourceItem(ctx, organizationId, args.fromItemId);
  // The team's colour, font and logo, or the client's when it is for one.
  const nodeType = getNodeType("carousel");
  const brand = nodeType
    ? withBrand(nodeType, {}, await brandOf(ctx, organizationId, from?.clientId))
    : {};
  const jobId = await draw(ctx, {
    organizationId,
    userId,
    settings: carouselSettings(args, brand),
    title: args.title ?? from?.title ?? "Carousel",
    ...(from ? { parentId: from._id } : {}),
    ...(from?.clientId ? { clientId: from.clientId } : {}),
  });
  return { jobId };
}

/** Draws a new carousel from slides written as text (the agent's make_carousel). */
export const makeFromText = mutation({
  args: { organizationId: v.string(), ...makeArgs },
  returns: v.object({ jobId: v.id("jobs") }),
  handler: (ctx, { organizationId, ...args }) => make(ctx, organizationId, args),
});

/** `makeFromText` for an MCP client, as the person it signed in as. */
export const makeAs = internalMutation({
  args: { organizationId: v.string(), userId: v.string(), ...makeArgs },
  returns: v.object({ jobId: v.id("jobs") }),
  handler: (ctx, { organizationId, userId, ...args }) =>
    make(ctx, organizationId, args, { organizationId, userId }),
});

/**
 * How a carousel drawn here is going: still drawing, failed with the toolkit's reason, or
 * done with its first slide's library file, to open.
 */
async function progressOf(ctx: QueryCtx, job: Doc<"jobs">) {
  if (job.status === "failed")
    return { status: "failed" as const, error: job.error ?? "The carousel could not be drawn." };
  if (job.status !== "done") return { status: "drawing" as const };
  const parts = await partsOf(ctx, job._id);
  const first = parts[0];
  if (!first) return { status: "drawing" as const };
  return {
    status: "done" as const,
    itemId: first._id,
    shortIds: parts.map((part) => part.shortId),
  };
}

export const progress = query({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job || job.stepId !== CAROUSEL_STEP) return null;
    await requireMember(ctx, job.organizationId);
    return await progressOf(ctx, job);
  },
});

/** `progress` for an MCP client. */
export const progressAs = internalMutation({
  args: { organizationId: v.string(), userId: v.string(), jobId: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("jobs", args.jobId);
    const job = id ? await ctx.db.get(id) : null;
    if (!job || job.stepId !== CAROUSEL_STEP || job.organizationId !== args.organizationId) {
      return fail("not_found", "There is no such carousel for this team.");
    }
    await memberOrCaller(ctx, job.organizationId, {
      organizationId: args.organizationId,
      userId: args.userId,
    });
    return await progressOf(ctx, job);
  },
});
