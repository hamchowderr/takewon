import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { mutation, query } from "../_generated/server";
import { requireMember } from "../lib/teamAuthz";
import { siteUrl } from "../lib/agentSignIn";
import { getCaller } from "../lib/caller";
import { isOperator, requireOperator } from "../lib/operator";
import { importLink, readLink, shownFailure } from "./links";

/**
 * # The welcome video
 *
 * The last onboarding screen plays a short hello from whoever runs this copy. The operator
 * sets it on Platform Admin, Welcome Video, as a link to a video file; until then the
 * placeholder in public/welcome plays. A team can bring it into its library to try editing
 * on, like any pasted link, or upload a recording of its own instead.
 */

/** Served by the web app, so a fresh copy has something to play. */
export const PLACEHOLDER_PATH = "/welcome/placeholder.mp4";

/** The name the video has in a team's library. */
export const WELCOME_NAME = "Welcome to takewon";

/** The video to play: the operator's link, or the placeholder (a path on this site). */
export const get = query({
  args: {},
  handler: async (ctx) => {
    if (!(await getCaller(ctx))) return null;
    const set = await ctx.db.query("welcomeVideo").first();
    return { url: set?.url ?? PLACEHOLDER_PATH, placeholder: !set };
  },
});

/** For the Admin page: the link set, if any, and when. Null for anyone but the operator. */
export const forOperator = query({
  args: {},
  handler: async (ctx) => {
    if (!(await isOperator(ctx))) return null;
    const set = await ctx.db.query("welcomeVideo").first();
    return set ? { url: set.url, setAt: set.setAt } : { url: null, setAt: null };
  },
});

/** Sets the video, or with no link goes back to the placeholder. Only the operator can. */
export const set = mutation({
  args: { url: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const caller = await requireOperator(ctx);
    const current = await ctx.db.query("welcomeVideo").first();
    if (!args.url?.trim()) {
      if (current) await ctx.db.delete(current._id);
      return;
    }
    const url = readLink(args.url);
    if (!url || url.startsWith("http:")) {
      throw new ConvexError({
        code: "invalid_input",
        message: "Paste a link to the video, starting with https://.",
      });
    }
    const row = { url, setBy: caller._id, setAt: Date.now() };
    if (current) await ctx.db.patch(current._id, row);
    else await ctx.db.insert("welcomeVideo", row);
  },
});

/** Where the toolkit downloads the video from: the placeholder needs this site's address. */
function downloadUrl(set: { url: string } | null): string {
  if (set) return set.url;
  const site = siteUrl();
  if (!site) {
    throw new ConvexError({
      code: "not_configured",
      message: "This copy has no SITE_URL, so the welcome video cannot be brought in.",
    });
  }
  return `${site}${PLACEHOLDER_PATH}`;
}

/**
 * Brings the welcome video into the team's library, to edit like any upload. Any member
 * can. Returns the upload it becomes.
 */
export const startWith = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args): Promise<Id<"uploads">> => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const set = await ctx.db.query("welcomeVideo").first();
    const { uploadId } = await importLink(ctx, {
      organizationId: args.organizationId,
      userId,
      url: downloadUrl(set),
      name: WELCOME_NAME,
    });
    return uploadId;
  },
});

/** How the welcome video is coming in: its library file once it is there. */
export const progress = query({
  args: { organizationId: v.string(), uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const found = await ctx.db
      .query("linkImports")
      .withIndex("by_upload", (q) => q.eq("uploadId", args.uploadId))
      .first();
    if (!found || found.organizationId !== args.organizationId) return null;
    if (found.status === "failed") {
      return { status: "failed" as const, error: shownFailure(found.error ?? null), itemId: null };
    }
    const item = await ctx.db
      .query("libraryItems")
      .withIndex("by_upload", (q) => q.eq("uploadId", args.uploadId))
      .first();
    return item
      ? { status: "ready" as const, error: null, itemId: item._id }
      : { status: "importing" as const, error: null, itemId: null };
  },
});
