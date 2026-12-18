import { formatMoment } from "@takewon/review-core";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
  type ActionCtx,
  action,
  internalAction,
  internalMutation,
  internalQuery,
} from "../_generated/server";
import { MANAGER_ROLES, requireMember } from "../lib/authz";
import { decryptSecret } from "../lib/crypto";
import { signingSecretOf } from "../lib/slackApp";
import {
  channelsOf,
  joinChannel,
  nameOf,
  plainFromSlack,
  postMessage,
  postEphemeral,
  type SlackChannel,
  slackEscape,
  slackUserByEmail,
} from "../lib/slackApi";
import { type ReviewPost, reviewPostValidator } from "../lib/slackPosts";
import { postBasics, reviewPath } from "../lib/reviewPost";
import { slackMemberOf } from "../lib/slackMember";
import { slackSigned } from "../lib/slackSignature";

// Review activity in the team's Slack channel, and replies written there coming back.
// New reviews, client feedback and mentions are posted to the channel the team picked in
// Settings. Each comment thread gets its own Slack thread, and a teammate's reply in that
// Slack thread becomes their reply in the review room.

const outcome = v.union(
  v.object({ ok: v.literal(true) }),
  v.object({ ok: v.literal(false), detail: v.string() }),
);

export const connectionFor = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    return await ctx.db
      .query("slackConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .unique();
  },
});

/** The channels Settings offers for review alerts. Owners and admins only. */
export const channels = action({
  args: { organizationId: v.string() },
  handler: async (ctx, args): Promise<SlackChannel[] | null> => {
    const connection: Doc<"slackConnections"> | null = await ctx.runQuery(
      internal.integrations.slackReview.connectionFor,
      args,
    );
    if (!connection) return null;
    return await channelsOf(await decryptSecret(connection.botTokenCipher));
  },
});

/** Picks the channel review activity goes to, or none. Owners and admins only. */
export const setAlertChannel = action({
  args: { organizationId: v.string(), channelId: v.union(v.null(), v.string()) },
  returns: outcome,
  handler: async (ctx, args) => {
    const connection: Doc<"slackConnections"> | null = await ctx.runQuery(
      internal.integrations.slackReview.connectionFor,
      { organizationId: args.organizationId },
    );
    if (!connection) {
      return { ok: false as const, detail: "Connect Slack first." };
    }
    if (args.channelId === null) {
      await ctx.runMutation(internal.integrations.slackReview.saveAlertChannel, {
        connectionId: connection._id,
        channel: null,
      });
      return { ok: true as const };
    }
    const token = await decryptSecret(connection.botTokenCipher);
    const channel = (await channelsOf(token))?.find((one) => one.id === args.channelId);
    if (!channel) {
      return {
        ok: false as const,
        detail:
          "Slack did not list that channel. For a private channel, invite the app to it in Slack first.",
      };
    }
    // The app must be in the channel to see the replies people write there.
    if (!channel.private && !(await joinChannel(token, channel.id))) {
      return {
        ok: false as const,
        detail: `The app could not join #${channel.name}. Invite it to the channel in Slack, then pick it again.`,
      };
    }
    await ctx.runMutation(internal.integrations.slackReview.saveAlertChannel, {
      connectionId: connection._id,
      channel: { id: channel.id, name: channel.name },
    });
    return { ok: true as const };
  },
});

export const saveAlertChannel = internalMutation({
  args: {
    connectionId: v.id("slackConnections"),
    channel: v.union(v.null(), v.object({ id: v.string(), name: v.string() })),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.connectionId, {
      alertChannelId: args.channel?.id,
      alertChannelName: args.channel?.name,
    });
  },
});

/** Everything a post needs, read in one go. */
export const postContext = internalQuery({
  args: { organizationId: v.string(), post: reviewPostValidator },
  handler: async (ctx, { organizationId, post }) => {
    const connection = await ctx.db
      .query("slackConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
      .unique();
    const review = await ctx.db.get(post.reviewId);
    if (!connection?.alertChannelId || !review) return null;
    const { basics, thread, members } = await postBasics(
      ctx,
      organizationId,
      post,
      review,
      "slackThreads",
    );
    return {
      slackTeamId: connection.slackTeamId,
      channelId: connection.alertChannelId,
      tokenCipher: connection.botTokenCipher,
      ...basics,
      threadTs: thread?.threadTs ?? null,
      mentionedEmails:
        post.kind === "mention"
          ? members
              .filter((member) => post.mentioned.includes(member.userId))
              .map((member) => ({ name: member.name, email: member.email }))
          : [],
    };
  },
});

function siteUrl(path: string): string {
  return `${(process.env.SITE_URL ?? "").replace(/\/+$/, "")}${path}`;
}

/** Quotes a comment the way Slack shows a quote: every line starts with "> ". */
function quoted(body: string): string {
  return slackEscape(body)
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
}

/** The words of a post. Exported for the tests. */
export function postText(
  post: ReviewPost,
  context: {
    reviewTitle: string;
    fromAutomation: boolean;
    openedBy: string | null;
    clipCount: number;
    clipId: string | null;
    clipTitle: string | null;
    time: number | null;
    threadTs: string | null;
  },
  tags: string[],
): string {
  const link = `<${siteUrl(reviewPath(post, context.clipId))}|${slackEscape(context.reviewTitle)}>`;
  const where =
    context.time === null
      ? link
      : `${link}, ${slackEscape(context.clipTitle ?? "a clip")} at ${formatMoment(context.time)}`;
  const tagged = tags.length > 0 ? `${tags.join(" ")} ` : "";

  switch (post.kind) {
    case "review_opened": {
      const clips = context.clipCount === 1 ? "1 clip" : `${context.clipCount} clips`;
      if (context.fromAutomation) {
        return `New review: ${link} (${clips}). The automation is waiting for someone to approve it.`;
      }
      return `New review: ${link} (${clips})${
        context.openedBy ? `, opened by ${slackEscape(context.openedBy)}` : ""
      }.`;
    }
    case "client_feedback": {
      if (context.threadTs)
        return `*${slackEscape(post.from)}* (client): ${slackEscape(post.body)}`;
      return post.commentId
        ? `*${slackEscape(post.from)}* (client) commented on ${where}:\n${quoted(post.body)}`
        : `*${slackEscape(post.from)}* (client) on ${link}: ${slackEscape(post.body)}`;
    }
    case "mention": {
      const who = tags.length > 0 ? tags.join(" ") : "someone";
      if (context.threadTs)
        return `${tagged}*${slackEscape(post.from)}*: ${slackEscape(post.body)}`;
      return `*${slackEscape(post.from)}* mentioned ${who} on ${where}:\n${quoted(post.body)}`;
    }
    case "team_reply":
      return `*${slackEscape(post.from)}*: ${slackEscape(post.body)}`;
  }
}

/** Posts one piece of review activity to the team's channel. */
export const post = internalAction({
  args: { organizationId: v.string(), post: reviewPostValidator },
  handler: async (ctx, args) => {
    const context = await ctx.runQuery(internal.integrations.slackReview.postContext, args);
    if (!context) return;
    // A teammate's plain reply only goes into a thread the channel already has.
    if (args.post.kind === "team_reply" && !context.threadTs) return;
    const token = await decryptSecret(context.tokenCipher);
    const tags: string[] = [];
    for (const person of context.mentionedEmails) {
      const slackUser = await slackUserByEmail(token, person.email);
      tags.push(slackUser ? `<@${slackUser}>` : `@${slackEscape(person.name)}`);
    }
    // Always as takewon, with the writer's name in the words: Slack does not allow an app
    // to post under a person's own name and picture.
    const ts = await postMessage(token, {
      channel: context.channelId,
      text: postText(args.post, context, tags),
      threadTs: context.threadTs ?? undefined,
    });
    const commentId = "commentId" in args.post ? args.post.commentId : undefined;
    if (ts && commentId && !context.threadTs) {
      await ctx.runMutation(internal.integrations.slackReview.rememberThread, {
        organizationId: args.organizationId,
        slackTeamId: context.slackTeamId,
        channelId: context.channelId,
        threadTs: ts,
        reviewId: args.post.reviewId,
        commentId,
      });
    }
  },
});

export const rememberThread = internalMutation({
  args: {
    organizationId: v.string(),
    slackTeamId: v.string(),
    channelId: v.string(),
    threadTs: v.string(),
    reviewId: v.id("reviews"),
    commentId: v.id("reviewComments"),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("slackThreads")
      .withIndex("by_comment", (q) => q.eq("commentId", args.commentId))
      .first();
    if (!existing) await ctx.db.insert("slackThreads", args);
  },
});

export const threadFor = internalQuery({
  args: { slackTeamId: v.string(), channelId: v.string(), threadTs: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("slackThreads")
      .withIndex("by_slack_thread", (q) =>
        q
          .eq("slackTeamId", args.slackTeamId)
          .eq("channelId", args.channelId)
          .eq("threadTs", args.threadTs),
      )
      .first();
  },
});

type SlackMessageEvent = {
  type?: string;
  subtype?: string;
  bot_id?: string;
  user?: string;
  text?: string;
  ts?: string;
  thread_ts?: string;
  channel?: string;
  /** tokens_revoked: which kinds of token the workspace took back. */
  tokens?: { bot?: string[] };
};

/** The workspace removed the app, or took back its bot token. */
export function removesApp(event: SlackMessageEvent): boolean {
  return (
    event.type === "app_uninstalled" ||
    (event.type === "tokens_revoked" && (event.tokens?.bot?.length ?? 0) > 0)
  );
}

type ThreadReply = { user: string; channel: string; ts: string; threadTs: string; text: string };

/** A person's own reply inside a thread, or null for anything else (bots, edits, new posts). */
export function threadReplyOf(event: SlackMessageEvent): ThreadReply | null {
  if (event.type !== "message" || event.subtype || event.bot_id) return null;
  const { user, channel, ts, thread_ts: threadTs } = event;
  if (!user || !channel || !ts || !threadTs || threadTs === ts) return null;
  return { user, channel, ts, threadTs, text: event.text ?? "" };
}

/** Why a reply stays in Slack when its writer is not found on the team. */
export function notOnTeamText(email: string | null): string {
  return email
    ? `Your reply stays in Slack: ${email} is not on the team in the dashboard, so it was not added to the review.`
    : "Your reply stays in Slack: the dashboard could not read your Slack email address, so it was not added to the review.";
}

/** Names for the people a reply mentions, leaving out the dashboard's own bot. */
async function mentionedNames(text: string, token: string, botUserId: string | undefined) {
  const names: Record<string, string> = {};
  for (const id of new Set([...text.matchAll(/<@([A-Z0-9]+)/g)].map((m) => m[1]))) {
    if (!id || id === botUserId) continue;
    const name = await nameOf(token, id);
    if (name) names[id] = name;
  }
  return names;
}

/** Writes a teammate's reply in a review's Slack thread into the review. */
async function takeReply(
  ctx: ActionCtx,
  connection: Doc<"slackConnections">,
  slackTeamId: string,
  reply: ThreadReply,
): Promise<number> {
  const thread: Doc<"slackThreads"> | null = await ctx.runQuery(
    internal.integrations.slackReview.threadFor,
    {
      slackTeamId,
      channelId: reply.channel,
      threadTs: reply.threadTs,
    },
  );
  if (!thread || thread.organizationId !== connection.organizationId) return 200;
  const token = await decryptSecret(connection.botTokenCipher);
  const { member, email } = await slackMemberOf(ctx, connection, token, reply.user);
  if (!member) {
    await postEphemeral(token, {
      channel: reply.channel,
      user: reply.user,
      threadTs: reply.threadTs,
      text: notOnTeamText(email),
    });
    return 200;
  }
  const names = await mentionedNames(reply.text, token, connection.botUserId);
  const body = plainFromSlack(reply.text, names);
  if (!body) return 200;
  await ctx.runMutation(internal.review.reviews.commentFromSlack, {
    commentId: thread.commentId,
    userId: member.userId,
    authorName: member.name,
    body,
    slackTeamId,
    channelId: reply.channel,
    ts: reply.ts,
  });
  return 200;
}

/**
 * A Slack event the dashboard was sent: checked with the workspace's own signing secret,
 * and when it is a teammate's reply in a review thread, written into the review.
 * Returns the HTTP status to answer Slack with.
 */
export const takeEvent = internalAction({
  args: { body: v.string(), timestamp: v.string(), signature: v.string(), now: v.number() },
  handler: async (ctx, args): Promise<number> => {
    let parsed: { type?: string; team_id?: string; event?: SlackMessageEvent };
    try {
      parsed = JSON.parse(args.body);
    } catch {
      return 400;
    }
    if (parsed.type !== "event_callback" || typeof parsed.team_id !== "string") return 200;
    const connection: Doc<"slackConnections"> | null = await ctx.runQuery(
      internal.integrations.slack.bySlackTeam,
      { slackTeamId: parsed.team_id },
    );
    if (!connection) return 404;
    const secret = await signingSecretOf(connection);
    if (!(await slackSigned(secret, args))) return 401;

    const event = parsed.event ?? {};
    if (removesApp(event)) {
      await ctx.runMutation(internal.integrations.slack.forgetWorkspace, {
        slackTeamId: parsed.team_id,
      });
      return 200;
    }
    const reply = threadReplyOf(event);
    return reply ? takeReply(ctx, connection, parsed.team_id, reply) : 200;
  },
});
