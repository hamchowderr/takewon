import { defineTable } from "convex/server";
import { v } from "convex/values";
import { reviewPostValidator } from "../lib/reviewPost";

export const chatAppsTables = {
  // A team's own Slack app, so its people can talk to the agent in Slack. One Slack
  // workspace belongs to one team. The token and signing secret are stored encrypted and
  // never leave the server.
  slackConnections: defineTable({
    organizationId: v.string(),
    slackTeamId: v.string(),
    slackTeamName: v.string(),
    botUserId: v.string(),
    botTokenCipher: v.string(),
    signingSecretCipher: v.string(),
    connectedBy: v.string(),
    connectedAt: v.number(),
    // The channel review activity is posted to: new reviews, client feedback, mentions.
    // Left out: nothing is posted.
    alertChannelId: v.optional(v.string()),
    alertChannelName: v.optional(v.string()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_slack_team", ["slackTeamId"]),

  // Review activity waiting to be posted to a team's chat app (reviewChatPosts.ts). Each
  // team's posts to one app go one at a time through the chat queue, oldest first, so a
  // thread is started before its replies, and replies keep the order they were written in.
  reviewChatPosts: defineTable({
    app: v.union(
      v.literal("slack"),
      v.literal("discord"),
      v.literal("teams"),
      v.literal("telegram"),
    ),
    organizationId: v.string(),
    post: reviewPostValidator,
    // The comment thread it belongs to, if any.
    commentId: v.optional(v.id("reviewComments")),
    // Added to the chat queue. Posts from before the queue have none (reviewChatPosts.ts).
    queued: v.optional(v.boolean()),
  })
    .index("by_app_organization", ["app", "organizationId"])
    .index("by_app_comment", ["app", "commentId"])
    .index("by_organization", ["organizationId"]),

  // A review comment thread and the Slack thread it was posted as. Replies written in
  // that Slack thread come back to the review thread, and the other way round.
  slackThreads: defineTable({
    organizationId: v.string(),
    slackTeamId: v.string(),
    channelId: v.string(),
    threadTs: v.string(),
    reviewId: v.id("reviews"),
    commentId: v.id("reviewComments"),
  })
    .index("by_comment", ["commentId"])
    .index("by_slack_thread", ["slackTeamId", "channelId", "threadTs"])
    .index("by_review", ["reviewId"])
    .index("by_organization", ["organizationId"]),

  // Slack messages already brought into a review, so Slack sending one again (it does,
  // when an answer is slow) does not add it twice.
  slackReplies: defineTable({
    slackTeamId: v.string(),
    channelId: v.string(),
    ts: v.string(),
    commentId: v.id("reviewComments"),
  })
    .index("by_message", ["slackTeamId", "channelId", "ts"])
    .index("by_comment", ["commentId"]),

  // Who a Slack user is on the dashboard, found by their email address, and the
  // sign-in the agent uses to act as them. Rows go when the connection goes.
  slackPeople: defineTable({
    slackTeamId: v.string(),
    slackUserId: v.string(),
    organizationId: v.string(),
    userId: v.string(),
    sessionToken: v.string(),
    sessionExpiresAt: v.number(),
    // Linked on purpose with a code from Settings, because their Slack email is not the
    // one they use here. Such a link is kept whatever their Slack email says.
    linkedAt: v.optional(v.number()),
  })
    .index("by_slack_user", ["slackTeamId", "slackUserId"])
    .index("by_organization", ["organizationId"])
    .index("by_member", ["organizationId", "userId"]),

  // A one-time code a member made in Settings to link their Slack account by hand: they
  // send "link <code>" to the team's Slack app, which proves the Slack account is theirs.
  // Also a sign-in started with the dashboard's own Slack app (slackOAuth.ts): `code` is
  // then the state sent to Slack, and `kind` says whether it adds the app or links a person.
  slackLinkStarts: defineTable({
    code: v.string(),
    kind: v.optional(v.union(v.literal("install"), v.literal("person"))),
    organizationId: v.string(),
    userId: v.string(),
    createdAt: v.number(),
  })
    .index("by_code", ["code"])
    .index("by_organization", ["organizationId"]),

  // A one-time upload page the agent sent someone in a chat app (convex/review/chatUploads.ts):
  // files picked there go straight to the team's bucket, as that person, for an hour.
  // The token in the page's address is kept only as its SHA-256.
  // A video or sound file someone sent the team's Slack app, being copied into the bucket
  // (slackFiles.ts). One row per Slack file, so Slack's retries never copy it twice.
  slackFileCopies: defineTable({
    slackTeamId: v.string(),
    fileId: v.string(),
    organizationId: v.string(),
    uploadId: v.optional(v.id("uploads")),
    at: v.number(),
  })
    .index("by_file", ["slackTeamId", "fileId"])
    .index("by_organization", ["organizationId"]),

  chatUploadLinks: defineTable({
    tokenHash: v.string(),
    organizationId: v.string(),
    userId: v.string(),
    app: v.union(
      v.literal("slack"),
      v.literal("discord"),
      v.literal("telegram"),
      v.literal("teams_chat"),
    ),
    // The agent server's name for the chat it came from, so "got it" goes back there.
    chatRef: v.optional(v.string()),
    createdAt: v.number(),
    expiresAt: v.number(),
    uploadIds: v.array(v.id("uploads")),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_organization", ["organizationId"])
    .index("by_member", ["organizationId", "userId"])
    .index("by_expires", ["expiresAt"]),

  // Discord servers a team added the dashboard's one Discord bot to. The bot itself is
  // the deployment's (DISCORD_* env on the agent server and here), never a team's.
  discordServers: defineTable({
    organizationId: v.string(),
    guildId: v.string(),
    guildName: v.string(),
    addedBy: v.string(),
    addedAt: v.number(),
    // The channel in this server review activity is posted to, when the team picked one
    // here. A team has at most one such channel across its servers.
    alertChannelId: v.optional(v.string()),
    alertChannelName: v.optional(v.string()),
    // The webhook in that channel that copies a teammate's reply under their own name
    // and picture. Made the first time it is needed; its token is kept encrypted.
    reviewWebhook: v.optional(
      v.object({ channelId: v.string(), id: v.string(), tokenCipher: v.string() }),
    ),
  })
    .index("by_organization", ["organizationId"])
    .index("by_guild", ["guildId"]),

  // A review comment thread as a Discord thread in the team's review channel: what
  // follows in the room goes there, and a teammate's reply there comes back.
  discordReviewThreads: defineTable({
    organizationId: v.string(),
    guildId: v.string(),
    channelId: v.string(),
    threadId: v.string(),
    reviewId: v.id("reviews"),
    commentId: v.id("reviewComments"),
  })
    .index("by_comment", ["commentId"])
    .index("by_thread", ["threadId"])
    .index("by_review", ["reviewId"])
    .index("by_organization", ["organizationId"]),

  // Discord messages already brought into a review, so one is never added twice.
  discordReplies: defineTable({
    messageId: v.string(),
    commentId: v.id("reviewComments"),
  })
    .index("by_message", ["messageId"])
    .index("by_comment", ["commentId"]),

  // A team member's own Discord account, linked by signing in with Discord once. Discord
  // gives bots no email address, so this is how the agent knows who wrote to it. The
  // sign-in the agent acts with is kept here and renewed when it runs low.
  discordPeople: defineTable({
    organizationId: v.string(),
    userId: v.string(),
    discordUserId: v.string(),
    discordName: v.string(),
    linkedAt: v.number(),
    sessionToken: v.optional(v.string()),
    sessionExpiresAt: v.optional(v.number()),
  })
    .index("by_discord_user", ["discordUserId", "organizationId"])
    .index("by_member", ["organizationId", "userId"]),

  // A Discord sign-in someone started from Settings, matched when Discord sends them back.
  // A Linked Roles sign-in started from /discord/linked-role (discordLinkedRole.ts): the
  // one-time state Discord sends back, and who started it. Used once, within 15 minutes.
  discordRoleLinkStarts: defineTable({
    nonce: v.string(),
    userId: v.string(),
    createdAt: v.number(),
  }).index("by_nonce", ["nonce"]),

  discordLinkStarts: defineTable({
    nonce: v.string(),
    organizationId: v.string(),
    userId: v.string(),
    kind: v.union(v.literal("server"), v.literal("person")),
    createdAt: v.number(),
  })
    .index("by_nonce", ["nonce"])
    .index("by_organization", ["organizationId"]),

  // The Microsoft organization (Entra tenant) a team linked for the agent in Microsoft
  // Teams. The bot is the deployment's (TEAMS_APP_* env here and on the agent server),
  // never a team's. One organization belongs to one team. Alerts can post to one channel.
  teamsTenants: defineTable({
    organizationId: v.string(),
    tenantId: v.string(),
    tenantName: v.string(),
    addedBy: v.string(),
    addedAt: v.number(),
    alertConversationId: v.optional(v.string()),
    alertServiceUrl: v.optional(v.string()),
    alertChannelName: v.optional(v.string()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_tenant", ["tenantId"]),

  // Teams (Microsoft Teams' own teams) the bot was seen in, so Settings can offer their
  // channels for alerts. Recorded when someone writes to the agent there.
  teamsTeams: defineTable({
    organizationId: v.string(),
    tenantId: v.string(),
    teamId: v.string(),
    teamName: v.string(),
    serviceUrl: v.string(),
    seenAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_team", ["teamId"]),

  // A team member's own Microsoft account, linked by signing in once (or found from their
  // Microsoft 365 connection). Teams says who wrote by their Entra object id.
  teamsPeople: defineTable({
    organizationId: v.string(),
    userId: v.string(),
    aadObjectId: v.string(),
    name: v.string(),
    linkedAt: v.number(),
    sessionToken: v.optional(v.string()),
    sessionExpiresAt: v.optional(v.number()),
    // Their 1:1 chat with the bot, where their own alerts go. Kept from the first message
    // they send the bot there, or made by the dashboard the first time it writes to them.
    personalConversationId: v.optional(v.string()),
    personalServiceUrl: v.optional(v.string()),
  })
    .index("by_aad_user", ["aadObjectId", "organizationId"])
    .index("by_member", ["organizationId", "userId"]),

  // A Microsoft sign-in for Teams someone started from Settings.
  teamsLinkStarts: defineTable({
    nonce: v.string(),
    organizationId: v.string(),
    userId: v.string(),
    kind: v.union(v.literal("organization"), v.literal("person")),
    createdAt: v.number(),
  })
    .index("by_nonce", ["nonce"])
    .index("by_organization", ["organizationId"]),

  // A review comment thread and the Teams reply thread it was posted as, in the team's
  // alert channel. Replies written in that Teams thread come back to the review thread.
  teamsReviewThreads: defineTable({
    organizationId: v.string(),
    // The channel's conversation id, and the id of the first message of the thread.
    conversationId: v.string(),
    rootActivityId: v.string(),
    serviceUrl: v.string(),
    reviewId: v.id("reviews"),
    commentId: v.id("reviewComments"),
  })
    .index("by_comment", ["commentId"])
    .index("by_teams_thread", ["conversationId", "rootActivityId"])
    .index("by_review", ["reviewId"])
    .index("by_organization", ["organizationId"]),

  // Teams messages already brought into a review, so a message Teams sends twice is
  // added once.
  teamsReplies: defineTable({
    conversationId: v.string(),
    activityId: v.string(),
    commentId: v.id("reviewComments"),
  })
    .index("by_message", ["conversationId", "activityId"])
    .index("by_comment", ["commentId"]),

  // A member's own Telegram account on a team, linked from Settings by opening the
  // dashboard's one Telegram bot with a one-time code. The agent then acts as them when
  // they write to the bot, and alerts go to their chat with it (`chatId`).
  telegramPeople: defineTable({
    organizationId: v.string(),
    userId: v.string(),
    telegramUserId: v.string(),
    // Their private chat with the bot, where alerts go.
    chatId: v.string(),
    telegramName: v.string(),
    username: v.optional(v.string()),
    linkedAt: v.number(),
    sessionToken: v.optional(v.string()),
    sessionExpiresAt: v.optional(v.number()),
  })
    .index("by_telegram_user", ["telegramUserId", "organizationId"])
    .index("by_member", ["organizationId", "userId"]),

  // A Telegram group the team added the bot to. Linked members can tag it there. At most
  // one of a team's groups hears its review activity (`reviews`), the way Slack's channel
  // does.
  telegramGroups: defineTable({
    organizationId: v.string(),
    chatId: v.string(),
    title: v.string(),
    addedBy: v.string(),
    addedAt: v.number(),
    reviews: v.optional(v.boolean()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_chat", ["chatId"]),

  // A message the bot posted about a review comment in the team's Telegram group. Every
  // post about the same comment replies to the first, and a teammate's Telegram reply to
  // any of them becomes their reply in the review room.
  telegramReviewPosts: defineTable({
    organizationId: v.string(),
    chatId: v.string(),
    messageId: v.number(),
    reviewId: v.id("reviews"),
    commentId: v.id("reviewComments"),
  })
    .index("by_comment", ["commentId"])
    .index("by_message", ["chatId", "messageId"])
    .index("by_organization", ["organizationId"]),

  // A teammate's Telegram reply already written into a review, so it is never added twice.
  telegramReviewReplies: defineTable({
    chatId: v.string(),
    messageId: v.number(),
    commentId: v.id("reviewComments"),
  })
    .index("by_message", ["chatId", "messageId"])
    .index("by_comment", ["commentId"]),

  // A one-time code made in Settings and sent to the bot with /start, to link a person
  // ("person") or a group ("group") to the team.
  telegramLinkStarts: defineTable({
    code: v.string(),
    organizationId: v.string(),
    userId: v.string(),
    kind: v.union(v.literal("person"), v.literal("group")),
    createdAt: v.number(),
  })
    .index("by_code", ["code"])
    .index("by_organization", ["organizationId"]),
};
