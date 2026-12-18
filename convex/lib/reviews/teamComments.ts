import { AGENT, asksAgent, cleanDrawing, COMMENT_LIMIT, mentionedIn } from "@takewon/review-core";
import { ConvexError } from "convex/values";
import { components, internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { type MutationCtx } from "../../_generated/server";
import { notify } from "../alerts";
import { checkNewComment } from "../reviews";

import { toReviewChannels } from "../reviewChannels";

/**
 * A reply written in a team chat under a review comment, as the teammate's reply in the
 * review room. Null when the comment or clip is gone, or the writer is not on the team.
 * Without `authorName`, the teammate's own name is used.
 */
export async function chatReply(
  ctx: MutationCtx,
  args: { commentId: Id<"reviewComments">; userId: string; authorName?: string; body: string },
  from: "slack" | "discord" | "teams" | "telegram",
): Promise<Id<"reviewComments"> | null> {
  const root = await ctx.db.get(args.commentId);
  const clip = root ? await ctx.db.get(root.clipId) : null;
  if (!root || !clip) return null;
  const team = await ctx.runQuery(components.betterAuth.members.people, {
    organizationId: clip.organizationId,
  });
  const member = team.find((person) => person.id === args.userId);
  if (!member) return null;
  return await writeTeamComment(
    ctx,
    clip,
    { userId: args.userId, name: args.authorName ?? member.name },
    {
      body: args.body.slice(0, COMMENT_LIMIT),
      time: root.time,
      version: root.version,
      parentId: root._id,
    },
    from,
  );
}

/**
 * Writes a teammate's comment or reply, wherever it was written: tells the people it
 * mentions, asks the agent when it says "@Agent", and keeps the team's Slack thread for
 * it up to date.
 */
export async function writeTeamComment(
  ctx: MutationCtx,
  clip: Doc<"reviewClips">,
  author: { userId: string; name: string },
  args: {
    body: string;
    time: number;
    version: number;
    parentId?: Id<"reviewComments">;
    drawing?: Doc<"reviewComments">["drawing"];
  },
  from: "room" | "slack" | "discord" | "teams" | "telegram",
): Promise<Id<"reviewComments">> {
  const { userId } = author;
  const checked = await checkNewComment(ctx, clip, args);
  const { body, existing } = checked;
  let { time, version } = checked;
  let parentId: Id<"reviewComments"> | undefined;
  if (args.parentId) {
    const parent = await ctx.db.get(args.parentId);
    if (!parent || parent.clipId !== clip._id) {
      throw new ConvexError({ code: "not_found", message: "That comment is gone." });
    }
    // Threads are one level deep: a reply to a reply joins the same thread.
    parentId = parent.parentId ?? parent._id;
    time = parent.time;
    version = parent.version;
    // A reply brings a resolved thread back.
    const root = parent.parentId ? await ctx.db.get(parent.parentId) : parent;
    if (root?.resolved) await ctx.db.patch(root._id, { resolved: false });
  }

  const id = await ctx.db.insert("reviewComments", {
    reviewId: clip.reviewId,
    clipId: clip._id,
    organizationId: clip.organizationId,
    version,
    time,
    body,
    authorId: userId,
    authorName: author.name,
    parentId,
    resolved: false,
    // A drawing belongs to the moment a thread is about, so a reply carries none.
    drawing: parentId ? undefined : (cleanDrawing(args.drawing) ?? undefined),
    slack: from === "slack" ? true : undefined,
    teams: from === "teams" ? true : undefined,
    telegram: from === "telegram" ? true : undefined,
  });

  // Teammates named after "@" hear about it, under the bell and by email as they chose.
  const team = await ctx.runQuery(components.betterAuth.members.people, {
    organizationId: clip.organizationId,
  });
  const mentioned = mentionedIn(body, team).filter((id) => id !== userId);
  if (mentioned.length > 0) {
    const review = await ctx.db.get(clip.reviewId);
    await notify(ctx, {
      organizationId: clip.organizationId,
      kind: "mention",
      recipients: mentioned,
      automationName: review?.title || clip.title,
      message: body,
      retries: 0,
      reviewId: clip.reviewId,
      clipId: clip._id,
      commentId: parentId ?? id,
      from: author.name,
    });
  }

  // "@Agent" asks for an answer in the same thread. It shows as thinking at once, and
  // the agent server fills it in (convex/agent/reviewAgent.ts).
  if (asksAgent(body)) {
    const root = parentId ?? id;
    const thinking = existing.some(
      (other) => other.agent?.state === "thinking" && (other.parentId ?? other._id) === root,
    );
    if (!thinking) {
      const answerId = await ctx.db.insert("reviewComments", {
        reviewId: clip.reviewId,
        clipId: clip._id,
        organizationId: clip.organizationId,
        version,
        time,
        body: "",
        authorId: AGENT.id,
        authorName: AGENT.name,
        parentId: root,
        resolved: false,
        agent: { askedBy: userId, state: "thinking" },
      });
      await ctx.scheduler.runAfter(0, internal.agent.reviewAgent.answer, { answerId });
    }
  }

  // The team's chat channels hear about mentions, and a reply goes to each app's thread
  // when the conversation is already there. One written in an app is already in it.
  const review = await ctx.db.get(clip.reviewId);
  const except = from === "room" ? undefined : from;
  if (review && mentioned.length > 0) {
    await toReviewChannels(
      ctx,
      clip.organizationId,
      {
        kind: "mention",
        reviewId: review._id,
        commentId: parentId ?? id,
        from: author.name,
        fromUserId: userId,
        body,
        mentioned,
      },
      except,
    );
  } else if (review && parentId) {
    await toReviewChannels(
      ctx,
      clip.organizationId,
      {
        kind: "team_reply",
        reviewId: review._id,
        commentId: parentId,
        from: author.name,
        fromUserId: userId,
        body,
      },
      except,
    );
  }
  return id;
}
