import { defineTable } from "convex/server";
import { v } from "convex/values";
import { appearanceValidator } from "../lib/appearance";
import { tourIdValidator } from "../lib/tours";
import {
  agentSettingsValidator,
  captionSetupValidator,
  editorValidator,
  motionSetupValidator,
} from "./validators";

export const teamsTables = {
  teamSettings: defineTable({
    organizationId: v.string(),
    // How many jobs this team may have on the toolkit at the same time.
    maxParallelJobs: v.number(),
    // How many times a failed step in a run tries again before the run fails.
    stepRetries: v.optional(v.number()),
    // Days after a run finishes that its in-between files are taken away (inBetweenFiles.ts).
    // Left out: never; the team has to switch the clean-up on.
    clearInBetweenDays: v.optional(v.number()),
    // The most one run may spend on AI steps, in millionths of a dollar. Left out: no
    // limit (automation-core ai-spend.ts).
    aiLimit: v.optional(v.number()),
    // The video editors the team uses, which decides the files an export makes.
    editors: v.optional(v.array(editorValidator)),
    // How the agent works for this team: its model, house rules and default platforms.
    agent: v.optional(agentSettingsValidator),
    // How captions read and look: word fixes, saved styles and a style per video shape.
    captions: v.optional(captionSetupValidator),
    // How motion graphics and sound effects look and sound (Settings > Motion).
    motion: v.optional(motionSetupValidator),
    // The edit style an Edit In A Style step uses when it picks none (set on the Effects
    // page), and how strongly.
    editStyle: v.optional(
      v.object({
        id: v.string(),
        strength: v.union(v.literal("light"), v.literal("normal"), v.literal("strong")),
      }),
    ),
    // The team's own Anthropic API key, when it brings one: the agent and the AI steps then
    // run on the team's Anthropic account (anthropicKey.ts). Kept encrypted; only the agent
    // server reads it back, never a member's browser.
    anthropicKey: v.optional(
      v.object({ cipher: v.string(), hint: v.string(), setBy: v.string(), setAt: v.number() }),
    ),
    // The team's ChatGPT plan, when someone signed in with ChatGPT on a self-hosted copy:
    // the agent can then run on the plan's models (chatgptPlan.ts). The tokens are kept
    // encrypted in `cipher`; only the agent server gets an access token, never a browser.
    chatgptPlan: v.optional(
      v.object({
        cipher: v.string(),
        clientId: v.string(),
        hostId: v.string(),
        email: v.union(v.string(), v.null()),
        models: v.array(v.object({ slug: v.string(), name: v.string() })),
        // When the access token in `cipher` stops working, in ms.
        expiresAt: v.number(),
        // While one call refreshes the tokens, others wait instead of refreshing too: the
        // refresh token changes each time, so a second refresh would fail.
        refreshingUntil: v.optional(v.number()),
        setBy: v.string(),
        setAt: v.number(),
      }),
    ),
    // The host id and client id this team signs in to ChatGPT with, kept after signing out
    // so a later sign-in reuses them, as OpenAI asks (chatgptPlan.ts).
    chatgptClient: v.optional(
      v.object({
        hostId: v.string(),
        clientId: v.optional(v.string()),
        email: v.optional(v.string()),
      }),
    ),
    // The team's browser cookies for video sites (Site Sign-Ins, videoCookies.ts), one
    // entry per site, each kept encrypted and sent only with a download from that site.
    siteCookies: v.optional(
      v.array(
        v.object({
          site: v.string(),
          cipher: v.string(),
          setBy: v.string(),
          setAt: v.number(),
        }),
      ),
    ),
    // What the team makes and where it posts, from setting up (content-goals.ts). The
    // posting apps also become the agent's default platforms.
    contentGoals: v.optional(
      v.object({ kinds: v.array(v.string()), apps: v.array(v.string()), answeredAt: v.number() }),
    ),
    // What the team said about its business while setting up, edited on the Agent page
    // (business.ts). The agent and the AI steps read it (automation-core business.ts).
    business: v.optional(
      v.object({
        about: v.optional(v.string()),
        audience: v.optional(v.string()),
        promise: v.optional(v.string()),
        links: v.optional(v.string()),
        updatedAt: v.number(),
        updatedBy: v.string(),
      }),
    ),
  }).index("by_organization", ["organizationId"]),

  // A team's own FFmpeg steps, written by the agent (or a person) when no ready-made step
  // fits: a compose request with {{name}} blanks. See step-catalog's team-steps.ts.
  teamSteps: defineTable({
    organizationId: v.string(),
    title: v.string(),
    description: v.string(),
    blanks: v.array(
      v.object({
        name: v.string(),
        label: v.string(),
        kind: v.union(
          v.literal("file"),
          v.literal("text"),
          v.literal("number"),
          v.literal("color"),
          v.literal("choice"),
        ),
        default: v.optional(v.union(v.string(), v.number())),
        min: v.optional(v.number()),
        max: v.optional(v.number()),
        options: v.optional(v.array(v.string())),
        whole: v.optional(v.boolean()),
      }),
    ),
    primary: v.union(v.string(), v.null()),
    request: v.any(),
    createdBy: v.string(),
    updatedAt: v.number(),
  }).index("by_organization", ["organizationId"]),

  // A person who has been through a guided tour of the dashboard, finished or closed, so
  // it does not start by itself again. Per person, not per team: the dashboard is the same
  // on every team. No row means they have not.
  // A person's own profile, beside what Better Auth keeps (name, email, photo address):
  // their time zone, what they do on a team, and the stored file of their photo.
  profiles: defineTable({
    userId: v.string(),
    // An IANA zone such as "America/Los_Angeles". Summaries, calendar times, schedules
    // and the agent go by it. Filled from the browser the first time.
    timeZone: v.optional(v.string()),
    // What they do, such as "Editor". Shown beside their name on Members and to the agent.
    title: v.optional(v.string()),
    // Their uploaded photo, in Convex file storage. Better Auth's `image` holds its address.
    avatar: v.optional(v.id("_storage")),
    // How they like the app to look (color, font, spacing, roundness, page width). Only
    // what they changed; the rest is the app's own look. See convex/lib/appearance.ts.
    appearance: v.optional(appearanceValidator),
  }).index("by_user", ["userId"]),

  tourEnds: defineTable({
    userId: v.string(),
    tourId: tourIdValidator,
    how: v.union(v.literal("finished"), v.literal("closed")),
    endedAt: v.number(),
  }).index("by_user_and_tour", ["userId", "tourId"]),

  // A team's free trial on the hosted edition: made when the team is made, while trials
  // are on (TRIAL_DAYS, 3 unless set). A team without a row has no trial and no limit.
  teamTrials: defineTable({
    organizationId: v.string(),
    startedAt: v.number(),
    endsAt: v.number(),
    // Set by the operator once the team has bought: the trial no longer ends anything.
    paidAt: v.optional(v.number()),
    // Who made the team, their mailbox however it was written (lib/emailKey.ts), and a
    // keyed hash of the network they signed up from (lib/clientIp.ts). Used to find a
    // person's earlier trial, so a new email or a new team doesn't give fresh days.
    ownerId: v.optional(v.string()),
    emailKey: v.optional(v.string()),
    networkKey: v.optional(v.string()),
    // Set when this team got no fresh days because its owner, or their network, had a
    // trial already.
    repeatOf: v.optional(v.union(v.literal("email"), v.literal("network"))),
  })
    .index("by_organization", ["organizationId"])
    .index("by_email_key", ["emailKey"])
    .index("by_network_and_started", ["networkKey", "startedAt"]),

  // The tips a team's owner was sent during its free trial (convex/team/trialTips.ts), so each
  // goes once, and the thanks once the team bought.
  trialTipsSent: defineTable({
    organizationId: v.string(),
    tip: v.union(
      v.literal("first_upload"),
      v.literal("clips_ready"),
      v.literal("every_upload"),
      v.literal("come_back"),
      v.literal("come_back_later"),
      v.literal("thanks"),
    ),
    sentAt: v.number(),
  }).index("by_organization_and_tip", ["organizationId", "tip"]),

  // The moving previews being made for a team's "clips ready" tip: one GIF job per clip
  // (up to three). The tip goes once they are all finished, or after a few minutes with
  // whatever is ready (trialTips.ts).
  tipPreviews: defineTable({
    organizationId: v.string(),
    runId: v.id("runs"),
    jobIds: v.array(v.id("jobs")),
    status: v.union(v.literal("waiting"), v.literal("sent")),
  }).index("by_organization", ["organizationId"]),

  // Where each person signed up from, on the hosted edition: their mailbox however it was
  // written and a keyed hash of their network, never the address itself.
  signUps: defineTable({
    userId: v.string(),
    emailKey: v.string(),
    networkKey: v.string(),
    at: v.number(),
  }).index("by_user", ["userId"]),

  // Teams and people the operator has blocked (blocks.ts). A blocked team keeps all it
  // made but starts nothing new; a blocked person can't sign in at all.
  blocks: defineTable({
    kind: v.union(v.literal("team"), v.literal("user")),
    targetId: v.string(),
    reason: v.optional(v.string()),
    blockedAt: v.number(),
  }).index("by_kind_and_target", ["kind", "targetId"]),

  // The video at the end of onboarding (welcomeVideo.ts): one row, set by the operator on
  // Platform Admin, Welcome Video. With none, the placeholder in public/welcome plays.
  welcomeVideo: defineTable({
    url: v.string(),
    setBy: v.string(),
    setAt: v.number(),
  }),
  // A team being deleted (teamDeletion.ts). Better Auth removes the team, its members and
  // invitations at once; this tracks taking away everything else it made: its files in
  // storage first, then its rows here, table by table. Kept once finished, as a record
  // that the team's data is gone. Holds no names of people or files.
  teamDeletions: defineTable({
    organizationId: v.string(),
    // The team's name when it was deleted, for the operator.
    name: v.string(),
    // Who deleted it, or whose account deletion took it with them.
    by: v.string(),
    reason: v.union(v.literal("team"), v.literal("account")),
    startedAt: v.number(),
    phase: v.union(v.literal("files"), v.literal("rows"), v.literal("done")),
    // The table the row purge is on, as its place in lib/teamPurge.ts's list.
    table: v.number(),
    filesDeleted: v.number(),
    rowsDeleted: v.number(),
    // Set when the team's storage could not be reached after every try: the rows are
    // taken away regardless, and this says what was left.
    filesProblem: v.optional(v.string()),
    finishedAt: v.optional(v.number()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_phase", ["phase"]),
};
