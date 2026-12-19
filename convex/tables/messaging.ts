import { defineTable } from "convex/server";
import { v } from "convex/values";
import { broadcastAudience, chatAppValidator, kindChannels, newsSource } from "./validators";

export const messagingTables = {
  alerts: defineTable({
    organizationId: v.string(),
    // "run_failed": a run ended with a failed step. "approval_waiting": a run reached an
    // approval step and waits for the people in `recipients` to decide.
    // "approval_timed_out": nobody decided in time, so the step decided by itself.
    // "mention": someone wrote @ and a member's name in a review comment.
    // "agent_answer": the agent answered the "@Agent" question of the member in `recipients`.
    // "client_feedback": a client commented or gave their verdict through a share link.
    kind: v.union(
      v.literal("run_failed"),
      v.literal("approval_waiting"),
      v.literal("approval_timed_out"),
      v.literal("mention"),
      v.literal("agent_answer"),
      v.literal("client_feedback"),
      // "ready_for_review": a new version went into a project's slot and waits for review.
      v.literal("ready_for_review"),
      // "clip_finished": a run is done and its finished files were kept in Files.
      v.literal("clip_finished"),
      // "footage_problem": a Check Footage step found footage that needs another look.
      v.literal("footage_problem"),
      // "rights_ending": a deal's usage rights end within a week. `automationName` holds
      // the creator's name, `stepName` the client's, and `message` says when.
      v.literal("rights_ending"),
    ),
    // The members it is for. Left out: everyone on the team.
    recipients: v.optional(v.array(v.string())),
    // For "approval_waiting": the step waiting. The alert goes once it is decided.
    runStepId: v.optional(v.id("runSteps")),
    // The run it is about. Left out for a mention in a review.
    runId: v.optional(v.id("runs")),
    automationId: v.optional(v.id("automations")),
    // The automation's name, or for a mention the review's title.
    automationName: v.string(),
    // The step that failed, as it is named on the canvas.
    stepName: v.optional(v.string()),
    message: v.string(),
    // How many times that step tried again before giving up.
    retries: v.number(),
    // For a mention or client feedback: the review, clip and thread, and who wrote it.
    reviewId: v.optional(v.id("reviews")),
    clipId: v.optional(v.id("reviewClips")),
    commentId: v.optional(v.id("reviewComments")),
    from: v.optional(v.string()),
    // For "rights_ending": the creator it is about.
    creatorId: v.optional(v.id("creators")),
    // The members who have seen it.
    seenBy: v.array(v.string()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_runStep", ["runStepId"]),

  // The toSend account this dashboard sends email through: failed-run alerts, sign-in
  // emails and team invitations. One for the whole deployment, set once in Settings by
  // the team named here. TOSEND_API_KEY and EMAIL_FROM on the deployment win over it.
  emailConnections: defineTable({
    organizationId: v.string(),
    // AES-GCM ciphertext of the toSend API key.
    apiKeyCipher: v.string(),
    apiKeyHint: v.string(),
    fromEmail: v.string(),
    fromName: v.optional(v.string()),
    createdBy: v.string(),
    status: v.union(v.literal("ok"), v.literal("failing")),
    // Why the last email could not be sent, in plain words.
    lastError: v.union(v.null(), v.string()),
  }).index("by_organization", ["organizationId"]),

  // A member who has switched off emails about failed runs for a team. No row means
  // they get them.
  // Each alert message a chat app was sent, so that once an approval is decided (from the
  // dashboard or any app) every message about it can be changed to say so and lose its
  // buttons. `userId` is left out for a message to a team channel rather than a person.
  chatAlertMessages: defineTable({
    organizationId: v.string(),
    alertId: v.id("alerts"),
    // The approval step it asks about, kept because the alert itself goes once decided.
    runStepId: v.optional(v.id("runSteps")),
    // The run it is about, for the same reason: a reply under it asks about this run.
    runId: v.optional(v.id("runs")),
    app: chatAppValidator,
    userId: v.optional(v.string()),
    // Whatever the app needs to find the message again, such as "chat id:message id".
    ref: v.string(),
    // The text it was sent with, so it can be edited without building it again.
    text: v.string(),
    // The thread replies to it land in, as the app names it to the agent (SentMessage).
    thread: v.optional(v.string()),
    settledAt: v.optional(v.number()),
  })
    .index("by_alert", ["alertId"])
    .index("by_app_thread", ["app", "thread"])
    .index("by_runStep", ["runStepId"])
    .index("by_organization", ["organizationId"])
    .index("by_app_ref", ["app", "ref"]),

  // Addresses toSend reported back: a bounce or a spam complaint (POST /email/events).
  // toSend already stops sending to them; this is so the app can say why someone hears
  // nothing. One row per address, the latest report.
  emailProblems: defineTable({
    email: v.string(),
    kind: v.union(v.literal("bounced"), v.literal("complaint")),
    // A bounce that will keep happening (the mailbox does not exist), not a full inbox.
    permanent: v.boolean(),
    reason: v.string(),
    at: v.number(),
  }).index("by_email", ["email"]),

  // Product news (newsletters): one row per email address that asked for it, with or
  // without an account. Website sign-ups stay "pending" until they confirm by email
  // (double opt-in). Only "subscribed" rows get product news. See convex/team/news.ts.
  subscribers: defineTable({
    email: v.string(),
    userId: v.optional(v.string()),
    name: v.optional(v.string()),
    status: v.union(v.literal("pending"), v.literal("subscribed"), v.literal("unsubscribed")),
    source: newsSource,
    subscribedAt: v.optional(v.number()),
    unsubscribedAt: v.optional(v.number()),
    // When the confirmation email last went out, for a website sign-up.
    confirmSentAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_email", ["email"])
    .index("by_user", ["userId"])
    .index("by_status", ["status", "updatedAt"])
    .index("by_updated", ["updatedAt"]),

  // Every time someone agreed to, confirmed or stopped product news: the proof of consent
  // EU and Canadian law ask for. Never changed or deleted, except with the person's account.
  // People who asked to test Takewon in beta on the website (convex/team/beta.ts). The site
  // sends each sign-up here server to server; the operator invites them from the Admin
  // page Beta Testers, and the row turns "joined" when that address makes an account.
  betaTesters: defineTable({
    email: v.string(),
    name: v.string(),
    // Their answers as the form asked them: the question, then what they picked or wrote.
    answers: v.array(v.object({ question: v.string(), answer: v.string() })),
    link: v.optional(v.string()),
    // Where they heard about it, as the form's own words ("The KINN").
    source: v.optional(v.string()),
    // Whether they ticked the form's newsletter box (that consent is in consentRecords).
    newsletter: v.boolean(),
    status: v.union(v.literal("applied"), v.literal("invited"), v.literal("joined")),
    timesApplied: v.number(),
    appliedAt: v.number(),
    invitedAt: v.optional(v.number()),
    joinedAt: v.optional(v.number()),
    userId: v.optional(v.string()),
    checkInSentAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_email", ["email"])
    .index("by_status", ["status", "updatedAt"])
    .index("by_updated", ["updatedAt"]),

  consentRecords: defineTable({
    email: v.string(),
    userId: v.optional(v.string()),
    action: v.union(v.literal("requested"), v.literal("given"), v.literal("withdrawn")),
    source: newsSource,
    // The exact words the person agreed to, where there were any.
    wording: v.optional(v.string()),
    // A keyed hash of their network (lib/clientIp.ts), never the address itself.
    networkKey: v.optional(v.string()),
    userAgent: v.optional(v.string()),
    broadcastId: v.optional(v.id("broadcasts")),
    at: v.number(),
  })
    .index("by_email", ["email", "at"])
    .index("by_broadcast", ["broadcastId"]),

  // Emails the operator writes on the Send An Email page (convex/team/broadcasts.ts).
  broadcasts: defineTable({
    subject: v.string(),
    heading: v.optional(v.string()),
    body: v.string(),
    button: v.optional(v.object({ label: v.string(), url: v.string() })),
    audience: broadcastAudience,
    status: v.union(
      v.literal("scheduled"),
      v.literal("sending"),
      v.literal("sent"),
      v.literal("cancelled"),
      v.literal("failed"),
    ),
    scheduledFor: v.optional(v.number()),
    scheduledJob: v.optional(v.id("_scheduled_functions")),
    createdBy: v.string(),
    createdAt: v.number(),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    // Why sending stopped, in plain words.
    problem: v.optional(v.string()),
    // Running counts, kept as each batch, bounce and unsubscribe comes in.
    recipients: v.number(),
    sent: v.number(),
    failed: v.number(),
    skipped: v.number(),
    bounced: v.number(),
    complaints: v.number(),
    unsubscribed: v.number(),
  })
    .index("by_created", ["createdAt"])
    .index("by_status", ["status"]),

  // One row per person a broadcast goes to.
  broadcastDeliveries: defineTable({
    broadcastId: v.id("broadcasts"),
    email: v.string(),
    userId: v.optional(v.string()),
    status: v.union(
      v.literal("queued"),
      v.literal("sending"),
      v.literal("sent"),
      v.literal("failed"),
      v.literal("skipped"),
    ),
    // Which batch of up to 100 took it, while it is being sent.
    batch: v.optional(v.number()),
    detail: v.optional(v.string()),
    messageId: v.optional(v.string()),
    // What toSend reported later about this email.
    problem: v.optional(v.union(v.literal("bounced"), v.literal("complaint"))),
    at: v.number(),
  })
    .index("by_broadcast", ["broadcastId", "status"])
    .index("by_broadcast_and_email", ["broadcastId", "email"])
    .index("by_email", ["email", "at"]),

  notificationPreferences: defineTable({
    organizationId: v.string(),
    userId: v.string(),
    // Per kind of news: under the bell, by email, and in each chat app the member linked.
    // Anything left out keeps its default (see NOTIFICATION_KINDS in
    // convex/lib/notifications.ts).
    kinds: v.optional(
      v.object({
        run_failed: v.optional(kindChannels),
        approval_waiting: v.optional(kindChannels),
        approval_timed_out: v.optional(kindChannels),
        mention: v.optional(kindChannels),
        agent_answer: v.optional(kindChannels),
        client_feedback: v.optional(kindChannels),
        ready_for_review: v.optional(kindChannels),
        clip_finished: v.optional(kindChannels),
        footage_problem: v.optional(kindChannels),
        rights_ending: v.optional(kindChannels),
        trial_tips: v.optional(kindChannels),
      }),
    ),
    // "now": each email as it happens. "daily": one summary a day at `digestHour` in
    // `timeZone`; approvals waiting still go at once. Left out: "now".
    emailTiming: v.optional(v.union(v.literal("now"), v.literal("daily"))),
    digestHour: v.optional(v.number()),
    // An IANA zone such as "America/Los_Angeles", from the member's browser.
    timeZone: v.optional(v.string()),
    // When the last daily summary covered up to.
    lastDigestAt: v.optional(v.number()),
  })
    .index("by_organization_and_user", ["organizationId", "userId"])
    .index("by_emailTiming", ["emailTiming"]),
};
