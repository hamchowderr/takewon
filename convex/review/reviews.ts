import { ConvexError, v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
  internalMutation,
  mutation,
  type MutationCtx,
  query,
  type QueryCtx,
} from "../_generated/server";
import { getCaller } from "../lib/caller";
import { isMember, requireMember } from "../lib/teamAuthz";
import { drawingValidator } from "../lib/drawing";
import {
  CLIP_LIMIT,
  COMMENTS_SHOWN,
  deleteComment,
  openReview,
  shareExpiryFrom,
  shareOf,
  sharesOf,
  VERSION_LIMIT,
} from "../lib/reviews";
import { forgetProjectRoom, mirrorClipVersion } from "../lib/projects";
import { decideProjectSlots } from "../lib/projectSlots";

import { decideApproval } from "../lib/runFinish";
import { chatReply, writeTeamComment } from "../lib/reviews/teamComments";

// A review shows this many comments at most; a room is for one round of notes.

const gone = () => new ConvexError({ code: "not_found", message: "This review is gone." });

async function commentsOf(ctx: QueryCtx | MutationCtx, reviewId: Id<"reviews">) {
  return await ctx.db
    .query("reviewComments")
    .withIndex("by_review", (q) => q.eq("reviewId", reviewId))
    .take(COMMENTS_SHOWN);
}

function openThreads(comments: Doc<"reviewComments">[]) {
  return comments.filter((comment) => !comment.parentId && !comment.resolved).length;
}

/** The team's reviews, newest first, with what is left to do on each. */
/** How many clip pictures a review's row on the Review page shows. */
const LISTED_COVERS = 6;

export const list = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const reviews = await ctx.db
      .query("reviews")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(60);
    return await Promise.all(
      reviews.map(async (review) => {
        const clips = await ctx.db
          .query("reviewClips")
          .withIndex("by_review", (q) => q.eq("reviewId", review._id))
          .take(CLIP_LIMIT);
        const comments = await commentsOf(ctx, review._id);
        const first = clips[0];
        return {
          _id: review._id,
          title: review.title,
          status: review.status,
          createdAt: review._creationTime,
          fromRun: review.runStepId !== undefined,
          clips: clips.length,
          cover: first ? first.versions[first.versions.length - 1].url : null,
          // The newest version of the first few clips, for the row's strip of pictures.
          covers: clips
            .slice(0, LISTED_COVERS)
            .map((clip) => clip.versions[clip.versions.length - 1].url),
          comments: comments.length,
          open: openThreads(comments),
        };
      }),
    );
  },
});

/** One review with its clips. Null when it is gone or belongs to another team. */
export const get = query({
  args: { reviewId: v.id("reviews") },
  handler: async (ctx, args) => {
    const review = await ctx.db.get(args.reviewId);
    if (!review || !(await isMember(ctx, review.organizationId))) return null;
    const clips = await ctx.db
      .query("reviewClips")
      .withIndex("by_review", (q) => q.eq("reviewId", review._id))
      .take(CLIP_LIMIT);
    const comments = await commentsOf(ctx, review._id);
    const step = review.runStepId ? await ctx.db.get(review.runStepId) : null;
    return {
      _id: review._id,
      organizationId: review.organizationId,
      title: review.title,
      status: review.status,
      createdAt: review._creationTime,
      decidedBy: review.decidedBy ?? null,
      decidedAt: review.decidedAt ?? null,
      // What the client said through the share link, if they have.
      clientVerdict: review.clientVerdict ?? null,
      // An automation is paused on this room and carries on when it is approved.
      holdsRun: step?.status === "waiting_approval",
      fromRun: review.runStepId !== undefined,
      clips: clips.map((clip) => {
        const own = comments.filter((comment) => comment.clipId === clip._id);
        return {
          _id: clip._id,
          title: clip.title,
          versions: clip.versions.map((version) => ({
            url: version.url,
            addedAt: version.addedAt,
          })),
          comments: own.length,
          open: openThreads(own),
        };
      }),
    };
  },
});

/** The room an approval step opened, so the run's page can point to it. */
export const forStep = query({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const review = await ctx.db
      .query("reviews")
      .withIndex("by_runStep", (q) => q.eq("runStepId", args.runStepId))
      .first();
    if (!review || !(await isMember(ctx, review.organizationId))) return null;
    return review._id;
  },
});

/** The comments on one clip, oldest first. */
export const comments = query({
  args: { clipId: v.id("reviewClips") },
  handler: async (ctx, args) => {
    const clip = await ctx.db.get(args.clipId);
    if (!clip || !(await isMember(ctx, clip.organizationId))) return [];
    const { userId } = await requireMember(ctx, clip.organizationId);
    const rows = await ctx.db
      .query("reviewComments")
      .withIndex("by_clip", (q) => q.eq("clipId", args.clipId))
      .take(COMMENTS_SHOWN);
    return rows.map((comment) => ({
      id: comment._id,
      parentId: comment.parentId ?? null,
      version: comment.version,
      time: comment.time,
      body: comment.body,
      authorId: comment.authorId,
      authorName: comment.authorName,
      createdAt: comment._creationTime,
      resolved: comment.resolved,
      client: comment.client === true,
      drawing: comment.drawing ?? null,
      mine: (comment.agent ? comment.agent.askedBy : comment.authorId) === userId,
      agent: comment.agent ?? null,
    }));
  },
});

/** The people on the team, to show who is here and to offer names after "@". */
export const people = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const people = await ctx.runQuery(components.betterAuth.members.people, {
      organizationId: args.organizationId,
    });
    return { me: userId, people };
  },
});

/** Opens a review of some files, one clip each. */
export const create = mutation({
  args: {
    organizationId: v.string(),
    title: v.optional(v.string()),
    urls: v.array(v.string()),
    // Readable names for the files, by link, as Outputs shows them.
    names: v.optional(v.record(v.string(), v.string())),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const urls = args.urls.filter((url) => /^https?:\/\//i.test(url));
    const reviewId = await openReview(ctx, {
      organizationId: args.organizationId,
      title: args.title ?? "",
      urls,
      createdBy: userId,
      names: args.names,
    });
    if (!reviewId) {
      throw new ConvexError({ code: "invalid", message: "Pick at least one file to review." });
    }
    return reviewId;
  },
});

/** Adds a changed clip as its next version. Earlier versions and their comments stay. */
export const addVersion = mutation({
  args: { clipId: v.id("reviewClips"), url: v.string() },
  handler: async (ctx, args) => {
    const clip = await ctx.db.get(args.clipId);
    if (!clip) throw gone();
    const { userId } = await requireMember(ctx, clip.organizationId);
    if (!/^https?:\/\//i.test(args.url)) {
      throw new ConvexError({ code: "invalid", message: "That is not a file address." });
    }
    if (clip.versions.length >= VERSION_LIMIT) {
      throw new ConvexError({ code: "limit", message: "This clip has too many versions." });
    }
    const version = { url: args.url, addedBy: userId, addedAt: Date.now() };
    await ctx.db.patch(clip._id, { versions: [...clip.versions, version] });
    await mirrorClipVersion(ctx, clip._id, version);
  },
});

/**
 * Approves the review or asks for changes. When an automation is paused on this room,
 * this is also the decision on its approval step: approving lets the run carry on.
 */
export const decide = mutation({
  args: { reviewId: v.id("reviews"), approved: v.boolean() },
  handler: async (ctx, args) => {
    const review = await ctx.db.get(args.reviewId);
    if (!review) throw gone();
    const { userId } = await requireMember(ctx, review.organizationId);
    if (review.status !== "open") {
      throw new ConvexError({ code: "conflict", message: "Someone has already decided this." });
    }
    const step = review.runStepId ? await ctx.db.get(review.runStepId) : null;
    if (step && step.status === "waiting_approval") {
      // This marks the review as decided too.
      await decideApproval(ctx, step, args.approved, userId);
      return;
    }
    await ctx.db.patch(review._id, {
      status: args.approved ? "approved" : "rejected",
      decidedBy: userId,
      decidedAt: Date.now(),
    });
    await decideProjectSlots(ctx, review._id, args.approved);
  },
});

/** Puts a decided review back in review. A run that has already moved on is not undone. */
export const reopen = mutation({
  args: { reviewId: v.id("reviews") },
  handler: async (ctx, args) => {
    const review = await ctx.db.get(args.reviewId);
    if (!review) throw gone();
    await requireMember(ctx, review.organizationId);
    // A client with the link can give a fresh verdict on the new round.
    await ctx.db.patch(review._id, {
      status: "open",
      decidedBy: undefined,
      decidedAt: undefined,
      clientVerdict: undefined,
    });
    // A new round: the link the team shared works for another 30 days from now.
    const share = await shareOf(ctx, review._id);
    if (share) await ctx.db.patch(share._id, { expiresAt: shareExpiryFrom(Date.now()) });
  },
});

/** Deletes a review with its clips and comments. The files themselves are not touched. */
export const remove = mutation({
  args: { reviewId: v.id("reviews") },
  handler: async (ctx, args) => {
    const review = await ctx.db.get(args.reviewId);
    if (!review) return;
    await requireMember(ctx, review.organizationId);
    const step = review.runStepId ? await ctx.db.get(review.runStepId) : null;
    if (step?.status === "waiting_approval") {
      throw new ConvexError({
        code: "conflict",
        message: "An automation is waiting on this review. Approve it or ask for changes first.",
      });
    }
    for (const comment of await commentsOf(ctx, review._id)) await ctx.db.delete(comment._id);
    const clips = await ctx.db
      .query("reviewClips")
      .withIndex("by_review", (q) => q.eq("reviewId", review._id))
      .take(CLIP_LIMIT);
    for (const clip of clips) await ctx.db.delete(clip._id);
    for (const share of await sharesOf(ctx, review._id)) await ctx.db.delete(share._id);
    await forgetProjectRoom(ctx, review._id);
    await ctx.db.delete(review._id);
  },
});

/** Writes a comment at a moment in a clip, or a reply to one. */
export const comment = mutation({
  args: {
    clipId: v.id("reviewClips"),
    body: v.string(),
    time: v.number(),
    version: v.number(),
    parentId: v.optional(v.id("reviewComments")),
    drawing: v.optional(drawingValidator),
  },
  handler: async (ctx, args) => {
    const clip = await ctx.db.get(args.clipId);
    if (!clip) throw gone();
    const { userId } = await requireMember(ctx, clip.organizationId);
    const user = await getCaller(ctx);
    return await writeTeamComment(
      ctx,
      clip,
      { userId, name: user?.name?.trim() || "Someone" },
      args,
      "room",
    );
  },
});

/** A teammate's reply written in the team's Teams thread for a review comment. */
export const commentFromTeams = internalMutation({
  args: {
    commentId: v.id("reviewComments"),
    userId: v.string(),
    body: v.string(),
    conversationId: v.string(),
    activityId: v.string(),
  },
  handler: async (ctx, args) => {
    const seen = await ctx.db
      .query("teamsReplies")
      .withIndex("by_message", (q) =>
        q.eq("conversationId", args.conversationId).eq("activityId", args.activityId),
      )
      .first();
    if (seen) return null;
    const id = await chatReply(ctx, args, "teams");
    if (id) {
      await ctx.db.insert("teamsReplies", {
        conversationId: args.conversationId,
        activityId: args.activityId,
        commentId: id,
      });
    }
    return id;
  },
});

/**
 * A teammate's reply written in the Slack thread for a review thread. Slack can send the
 * same message twice; it is written once.
 */
export const commentFromSlack = internalMutation({
  args: {
    commentId: v.id("reviewComments"),
    userId: v.string(),
    authorName: v.string(),
    body: v.string(),
    slackTeamId: v.string(),
    channelId: v.string(),
    ts: v.string(),
  },
  handler: async (ctx, args) => {
    const seen = await ctx.db
      .query("slackReplies")
      .withIndex("by_message", (q) =>
        q.eq("slackTeamId", args.slackTeamId).eq("channelId", args.channelId).eq("ts", args.ts),
      )
      .first();
    if (seen) return null;
    const id = await chatReply(ctx, args, "slack");
    if (id) {
      await ctx.db.insert("slackReplies", {
        slackTeamId: args.slackTeamId,
        channelId: args.channelId,
        ts: args.ts,
        commentId: id,
      });
    }
    return id;
  },
});

/**
 * A teammate's reply written in a review's Discord thread, as their reply in the review.
 * Each Discord message is brought in once, however often it arrives.
 */
export const commentFromDiscord = internalMutation({
  args: {
    commentId: v.id("reviewComments"),
    userId: v.string(),
    authorName: v.string(),
    body: v.string(),
    messageId: v.string(),
  },
  handler: async (ctx, args) => {
    const seen = await ctx.db
      .query("discordReplies")
      .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
      .first();
    if (seen) return null;
    const id = await chatReply(ctx, args, "discord");
    if (id) await ctx.db.insert("discordReplies", { messageId: args.messageId, commentId: id });
    return id;
  },
});

/**
 * A teammate's reply in the team's Telegram group, under one of the bot's posts about a
 * comment thread (convex/integrations/telegramReview.ts), written as their reply in the review room.
 */
export const commentFromTelegram = internalMutation({
  args: {
    commentId: v.id("reviewComments"),
    userId: v.string(),
    authorName: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => await chatReply(ctx, args, "telegram"),
});

/** Asks the agent again after an answer that did not come. Only the person who asked can. */
export const askAgentAgain = mutation({
  args: { commentId: v.id("reviewComments") },
  handler: async (ctx, args) => {
    const found = await ctx.db.get(args.commentId);
    if (!found?.agent)
      throw new ConvexError({ code: "not_found", message: "That answer is gone." });
    const { userId } = await requireMember(ctx, found.organizationId);
    if (found.agent.askedBy !== userId) {
      throw new ConvexError({
        code: "forbidden",
        message: "Only the person who asked can ask again.",
      });
    }
    if (found.agent.state !== "failed") return;
    await ctx.db.patch(found._id, { body: "", agent: { askedBy: userId, state: "thinking" } });
    await ctx.scheduler.runAfter(0, internal.agent.reviewAgent.answer, { answerId: found._id });
  },
});

/** Marks a thread as dealt with, or brings it back. */
export const resolve = mutation({
  args: { commentId: v.id("reviewComments"), resolved: v.boolean() },
  handler: async (ctx, args) => {
    const found = await ctx.db.get(args.commentId);
    if (!found) return;
    await requireMember(ctx, found.organizationId);
    await ctx.db.patch(found.parentId ?? found._id, { resolved: args.resolved });
  },
});

/** Deletes your own comment. Deleting the first comment of a thread deletes its replies. */
export const removeComment = mutation({
  args: { commentId: v.id("reviewComments") },
  handler: async (ctx, args) => {
    const found = await ctx.db.get(args.commentId);
    if (!found) return;
    const { userId } = await requireMember(ctx, found.organizationId);
    // The agent's answer belongs to whoever asked for it.
    const owner = found.agent ? found.agent.askedBy : found.authorId;
    if (owner !== userId) {
      throw new ConvexError({ code: "forbidden", message: "You can only delete your own." });
    }
    await deleteComment(ctx, found);
  },
});
