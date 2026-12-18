import { vOnCompleteArgs } from "@convex-dev/workpool";
import { vStartArgs } from "convex-fair-queue";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "../_generated/server";
import { chatPool } from "../lib/pools";
import { chatQueue } from "../lib/queues";
import type { ReviewPost } from "../lib/reviewPost";

// Review activity goes to a team's chat apps in the order it happened. Each app's post is
// an action, and actions started together finish in any order, so a reply could reach the
// chat before the comment that starts its thread, and land outside that thread. Instead,
// each team's posts to one app wait in `reviewChatPosts` and go through the chat queue one
// at a time, oldest first: when one is done (sent, failed or crashed, the pool always
// says), the queue starts the next. Other teams and other apps are not held up.

export type ChatApp = Doc<"reviewChatPosts">["app"];

const senders = {
  slack: internal.integrations.slackReview.post,
  discord: internal.integrations.discordReview.post,
  teams: internal.integrations.microsoftTeamsReview.post,
  telegram: internal.integrations.telegramReview.post,
} as const;

async function enqueue(ctx: MutationCtx, row: Doc<"reviewChatPosts">): Promise<void> {
  await ctx.db.patch(row._id, { queued: true });
  await chatQueue.enqueue(
    ctx,
    internal.review.reviewChatPosts.start,
    { postId: row._id },
    { key: `${row.app}:${row.organizationId}`, limit: 1 },
  );
}

/** Queues a post to one of the team's chat apps; it is sent once the ones before it are. */
export async function queueReviewPost(
  ctx: MutationCtx,
  app: ChatApp,
  organizationId: string,
  post: ReviewPost,
): Promise<void> {
  const postId = await ctx.db.insert("reviewChatPosts", {
    app,
    organizationId,
    post,
    commentId: "commentId" in post ? post.commentId : undefined,
  });
  await enqueue(ctx, (await ctx.db.get(postId))!);
}

/**
 * Whether a post for this comment thread is waiting to go to the app, so a reply written
 * before the thread has reached the chat still follows it there.
 */
export async function threadOnItsWay(
  ctx: QueryCtx,
  app: ChatApp,
  commentId: Id<"reviewComments">,
): Promise<boolean> {
  const waiting = await ctx.db
    .query("reviewChatPosts")
    .withIndex("by_app_comment", (q) => q.eq("app", app).eq("commentId", commentId))
    .first();
  return waiting !== null;
}

/** The chat queue's word that this post's turn has come: it goes to the chat pool. */
export const start = internalMutation({
  args: vStartArgs(v.object({ postId: v.id("reviewChatPosts") })),
  handler: async (ctx, { itemId, context }) => {
    const row = await ctx.db.get(context.postId);
    if (!row) {
      // Removed with its team while it waited: let the next one go.
      await chatQueue.release(ctx, itemId);
      return;
    }
    await chatPool.enqueueAction(
      ctx,
      senders[row.app],
      { organizationId: row.organizationId, post: row.post },
      { onComplete: internal.review.reviewChatPosts.sent, context: { postId: row._id, itemId } },
    );
  },
});

/** The chat pool's word that a review post is done, however it went: the next one goes. */
export const sent = internalMutation({
  args: vOnCompleteArgs(
    v.object({ postId: v.id("reviewChatPosts"), itemId: v.optional(v.string()) }),
  ),
  handler: async (ctx, { context, result }) => {
    if (result.kind === "failed") {
      console.warn("A review post to a chat app failed", result.error);
    }
    const row = await ctx.db.get(context.postId);
    if (row) await ctx.db.delete(row._id);
    if (context.itemId) {
      await chatQueue.release(ctx, context.itemId);
      return;
    }
    // A post sent before the chat queue was used: the team's posts that waited behind it
    // go into the queue now, oldest first.
    if (!row) return;
    const behind = await ctx.db
      .query("reviewChatPosts")
      .withIndex("by_app_organization", (q) =>
        q.eq("app", row.app).eq("organizationId", row.organizationId),
      )
      .take(100);
    for (const waiting of behind) if (!waiting.queued) await enqueue(ctx, waiting);
  },
});
