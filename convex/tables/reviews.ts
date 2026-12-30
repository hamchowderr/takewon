import { defineTable } from "convex/server";
import { v } from "convex/values";
import { drawingValidator } from "../lib/drawing";
import { brandKitValidator } from "./validators";

export const reviewsTables = {
  // A review room: a set of clips a team looks at together, comments on, and approves.
  // Opened by hand from Files (Recently Made), or by an approval step when a run reaches it.
  reviews: defineTable({
    organizationId: v.string(),
    title: v.string(),
    status: v.union(v.literal("open"), v.literal("approved"), v.literal("rejected")),
    // Set when an approval step opened the room. Deciding the room decides that step.
    runId: v.optional(v.id("runs")),
    runStepId: v.optional(v.id("runSteps")),
    // The person who opened it; null when a run did.
    createdBy: v.union(v.null(), v.string()),
    decidedBy: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
    // What the client said through the review's share link. It tells the team; only a
    // teammate's decision approves the review or lets a paused run carry on.
    clientVerdict: v.optional(
      v.object({ name: v.string(), approved: v.boolean(), at: v.number() }),
    ),
    // Set when an approval step lets the client decide: the room waits in that client's
    // portal, and the client's verdict decides the step.
    forClientId: v.optional(v.id("clients")),
  })
    .index("by_organization", ["organizationId"])
    .index("by_forClient_and_status", ["forClientId", "status"])
    .index("by_runStep", ["runStepId"]),

  // A link that lets someone outside the team, such as a client, open one review without
  // an account: watch the clips, comment, and say whether they approve. At most one per
  // review; switching it off deletes it, so the old link stops working for good.
  reviewShares: defineTable({
    reviewId: v.id("reviews"),
    organizationId: v.string(),
    // The secret in the link (/share/<token>).
    token: v.string(),
    createdBy: v.string(),
    // Whether the client may approve or ask for changes.
    allowVerdict: v.boolean(),
    // Whether the client sees the team's own threads too, or only their own.
    showTeamComments: v.boolean(),
    // Set when a client's portal opened this link. It then works only while that portal
    // is on, and takes what the client may do from the portal's settings as they are now.
    portalId: v.optional(v.id("clientPortals")),
    // When a link the team shared by hand stops working. Missing on links made before
    // links ran out: those last 30 days from when they were made. Portal links never do.
    expiresAt: v.optional(v.number()),
  })
    .index("by_token", ["token"])
    .index("by_review", ["reviewId"])
    .index("by_portal", ["portalId"])
    .index("by_organization", ["organizationId"]),

  // A client's portal: one link where the client sees only their own projects, in the
  // team's logo and colours, and opens each project's review room. At most one per client;
  // switching it off deletes it, so the old link stops working for good.
  clientPortals: defineTable({
    clientId: v.id("clients"),
    organizationId: v.string(),
    // The secret in the link (/portal/<token>).
    token: v.string(),
    createdBy: v.string(),
    // Passed on to each review room the client opens from the portal.
    allowVerdict: v.boolean(),
    showTeamComments: v.boolean(),
  })
    .index("by_token", ["token"])
    .index("by_client", ["clientId"])
    .index("by_organization", ["organizationId"]),

  // One clip in a review. A changed clip is added as a new version, so comments on the
  // earlier ones stay where they were made.
  reviewClips: defineTable({
    reviewId: v.id("reviews"),
    organizationId: v.string(),
    title: v.string(),
    versions: v.array(
      v.object({
        url: v.string(),
        // The person who added it; null when a run did.
        addedBy: v.union(v.null(), v.string()),
        addedAt: v.number(),
      }),
    ),
  })
    .index("by_review", ["reviewId"])
    .index("by_organization", ["organizationId"]),

  // A comment on a clip, pinned to a moment in it. A reply points at the comment that
  // started its thread and carries that comment's moment.
  reviewComments: defineTable({
    reviewId: v.id("reviews"),
    clipId: v.id("reviewClips"),
    organizationId: v.string(),
    // Which version of the clip was on screen, counted from 1.
    version: v.number(),
    // Seconds into the clip.
    time: v.number(),
    body: v.string(),
    authorId: v.string(),
    // The author's name when they wrote it, so the comment still reads after they leave.
    authorName: v.string(),
    parentId: v.optional(v.id("reviewComments")),
    resolved: v.boolean(),
    // Written through the review's share link by someone outside the team. Their
    // authorId is "guest:" and a random id their browser keeps.
    client: v.optional(v.boolean()),
    // Written by a teammate as a reply in the team's Slack thread for this comment.
    slack: v.optional(v.boolean()),
    // Written by a teammate as a reply in the team's Teams thread for this comment.
    teams: v.optional(v.boolean()),
    // Written by a teammate as a reply in the team's Telegram group.
    telegram: v.optional(v.boolean()),
    // Marks drawn over the paused frame, on a thread's first comment only.
    drawing: v.optional(drawingValidator),
    // Set on the agent's answer to an "@Agent" comment. The answer is written by the
    // agent server through Convex itself, never by the person who asked.
    agent: v.optional(
      v.object({
        // Who asked: their name is shown beside the answer, and only they can ask again.
        askedBy: v.string(),
        state: v.union(v.literal("thinking"), v.literal("answered"), v.literal("failed")),
      }),
    ),
  })
    .index("by_clip", ["clipId"])
    .index("by_review", ["reviewId"])
    .index("by_organization", ["organizationId"]),

  // A client an agency works for, inside one team. Its brand kit (brandKits) fills in before
  // the team's for the automations that are for it, and its finished files are kept in its
  // own folder.
  clients: defineTable({
    organizationId: v.string(),
    name: v.string(),
    // Where its finished files go, inside the team's folder. Left out: Clients/<name>/.
    deliveryFolder: v.optional(v.string()),
    createdBy: v.string(),
  }).index("by_organization", ["organizationId"]),

  // A brand kit, one for the team (no clientId or userId), one per client that has its own,
  // and one per person on the team who made one, for "Brand: Me" (convex/lib/brandKits.ts).
  // A person's kit belongs to this team only and never follows them to another.
  brandKits: defineTable({
    organizationId: v.string(),
    clientId: v.optional(v.id("clients")),
    userId: v.optional(v.string()),
    kit: brandKitValidator,
    updatedAt: v.number(),
    updatedBy: v.string(),
  }).index("by_organization_client_and_user", ["organizationId", "clientId", "userId"]),
};
