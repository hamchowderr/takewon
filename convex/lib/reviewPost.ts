import { type Infer, v } from "convex/values";
import { components } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * What happened in a review that the team's Slack channel hears about. A comment's
 * `commentId` is always the first comment of its thread, which is what a Slack thread
 * stands for.
 */
export const reviewPostValidator = v.union(
  v.object({ kind: v.literal("review_opened"), reviewId: v.id("reviews") }),
  v.object({
    kind: v.literal("client_feedback"),
    reviewId: v.id("reviews"),
    commentId: v.optional(v.id("reviewComments")),
    from: v.string(),
    body: v.string(),
  }),
  v.object({
    kind: v.literal("mention"),
    reviewId: v.id("reviews"),
    commentId: v.id("reviewComments"),
    from: v.string(),
    // The teammate who wrote it, so chat apps can show their name and picture.
    fromUserId: v.optional(v.string()),
    body: v.string(),
    mentioned: v.array(v.string()),
  }),
  v.object({
    kind: v.literal("team_reply"),
    reviewId: v.id("reviews"),
    commentId: v.id("reviewComments"),
    from: v.string(),
    fromUserId: v.optional(v.string()),
    body: v.string(),
  }),
);

export type ReviewPost = Infer<typeof reviewPostValidator>;

/** The tables that remember which chat thread stands for a review comment. */
type ThreadTable =
  "discordReviewThreads" | "teamsReviewThreads" | "slackThreads" | "telegramReviewPosts";

/** What every chat app's post about a review says, whichever app it goes to. */
export type PostBasics = {
  reviewTitle: string;
  fromAutomation: boolean;
  openedBy: string | null;
  clipCount: number;
  clipId: Id<"reviewClips"> | null;
  clipTitle: string | null;
  time: number | null;
};

type Member = { userId: string; name: string; email: string; role: string };

/**
 * Reads what a post about a review needs: the review's title and clips, the comment and
 * clip it is about, the app's thread for that comment, and the team's members by name.
 */
export async function postBasics<T extends ThreadTable>(
  ctx: QueryCtx,
  organizationId: string,
  post: ReviewPost,
  review: Doc<"reviews">,
  threads: T,
): Promise<{
  basics: PostBasics;
  thread: Doc<T> | null;
  members: Member[];
  nameOfMember: (userId: string | null) => string | null;
}>;
export async function postBasics(
  ctx: QueryCtx,
  organizationId: string,
  post: ReviewPost,
  review: Doc<"reviews">,
  threads: ThreadTable,
) {
  const commentId = "commentId" in post ? post.commentId : undefined;
  const comment = commentId ? await ctx.db.get(commentId) : null;
  const clip = comment ? await ctx.db.get(comment.clipId) : null;
  const thread = commentId
    ? await ctx.db
        .query(threads)
        .withIndex("by_comment", (q) => q.eq("commentId", commentId))
        .first()
    : null;
  const clips = await ctx.db
    .query("reviewClips")
    .withIndex("by_review", (q) => q.eq("reviewId", review._id))
    .take(51);
  const { members } = await ctx.runQuery(components.betterAuth.members.contactsFor, {
    organizationId,
  });
  const nameOfMember = (userId: string | null) =>
    members.find((member) => member.userId === userId)?.name ?? null;
  const basics: PostBasics = {
    reviewTitle: review.title,
    fromAutomation: Boolean(review.runId),
    openedBy: nameOfMember(review.createdBy),
    clipCount: clips.length,
    clipId: comment?.clipId ?? null,
    clipTitle: clip?.title ?? null,
    time: comment?.time ?? null,
  };
  return { basics, thread, members, nameOfMember };
}

/** Where a post points on the site: the review, opened on its clip and comment. */
export function reviewPath(post: ReviewPost, clipId: string | null): string {
  const query = new URLSearchParams();
  if (clipId) query.set("clip", clipId);
  if ("commentId" in post && post.commentId) query.set("comment", post.commentId);
  const tail = query.toString();
  return `/review/${post.reviewId}${tail ? `?${tail}` : ""}`;
}
