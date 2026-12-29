import { defineTable } from "convex/server";
import { v } from "convex/values";

export const momentsTables = {
  // A video's words with when each is said, from a transcript made with word timestamps,
  // kept so the same video is not transcribed again (Find more moments, Chapters after
  // Best Moments). `source` is the file's address without its query, so a fresh signed
  // link to the same file still finds it. t: the word, s: start, e: end, in seconds.
  // A Convex list holds 8,192 items, so a long video's words are kept in several rows:
  // `part` counts from 0 and `parts` is how many there are (a row without them is whole).
  spokenWords: defineTable({
    organizationId: v.string(),
    source: v.string(),
    words: v.array(v.object({ t: v.string(), s: v.number(), e: v.number() })),
    duration: v.number(),
    part: v.optional(v.number()),
    parts: v.optional(v.number()),
  }).index("by_source", ["organizationId", "source"]),

  // What a video shows every few seconds (toolkit /v1/video/screens), kept so it is looked
  // at once: `kinds` has a letter a frame, c camera, s slide, b busy slide, frame i at
  // i * every seconds. Best Moments uses it to skip moments on crowded slides.
  screenMaps: defineTable({
    organizationId: v.string(),
    source: v.string(),
    every: v.number(),
    kinds: v.string(),
  }).index("by_source", ["organizationId", "source"]),

  // The speaker's cut-out of a video (the toolkit's /v1/video/cutout mask), kept so it is
  // made once and reused by New Background and pieces behind the speaker (lib/masks.ts).
  // `source` is the video's address without its query, as in spokenWords.
  speakerMasks: defineTable({
    organizationId: v.string(),
    source: v.string(),
    mask: v.string(),
    savedAt: v.number(),
  }).index("by_source", ["organizationId", "source"]),

  // The model's answer to a Best Moments or Chapters question, kept so the same question
  // (the same transcript, settings and house rules) is not paid for twice. `question` is
  // the question's SHA-256. Forgotten after 30 days (crons.ts).
  pickAnswers: defineTable({
    organizationId: v.string(),
    question: v.string(),
    answer: v.string(),
    savedAt: v.number(),
  })
    .index("by_question", ["organizationId", "question"])
    .index("by_saved", ["savedAt"]),

  // Questions of an unattended run's pick, sent to Anthropic as one batch at half the
  // price; checked until the answers are in (moments.checkBatch).
  pickBatches: defineTable({
    organizationId: v.string(),
    runStepId: v.id("runSteps"),
    batchId: v.string(),
    sentAt: v.number(),
    checks: v.number(),
  })
    .index("by_step", ["runStepId"])
    .index("by_organization", ["organizationId"]),

  // A moment a Best Moments step cut from a video, so a later run on the same video can
  // find new ones instead of the same again.
  pickedMoments: defineTable({
    organizationId: v.string(),
    source: v.string(),
    start: v.number(),
    end: v.number(),
    runId: v.id("runs"),
  }).index("by_source", ["organizationId", "source"]),

  // Something people should know about: a run that failed after all its tries, an
  // approval waiting or run out of time, a mention in a review. Shown under the bell to
  // the members it is for until each has seen it, unless they switched that kind off in
  // their notification settings.
  // The creators who film for the team, named as their folders are, so their runs match.
  creators: defineTable({
    organizationId: v.string(),
    name: v.string(),
    note: v.optional(v.string()),
    createdBy: v.string(),
  }).index("by_organization", ["organizationId"]),

  // Usage rights, one per deal: how long footage a creator filmed may be used, for which
  // client and how. A week before the last day the team hears about it (convex/style/creators.ts).
  creatorRights: defineTable({
    organizationId: v.string(),
    creatorId: v.id("creators"),
    // The brand the deal is with. Left out: the team's own content.
    clientId: v.optional(v.id("clients")),
    // The last day the footage may be used, "YYYY-MM-DD".
    endsOn: v.string(),
    usage: v.union(v.literal("organic"), v.literal("paid"), v.literal("both")),
    note: v.optional(v.string()),
    // The end date a week-before alert has gone out for, so it goes once per date.
    alertedFor: v.optional(v.string()),
    updatedBy: v.string(),
    updatedAt: v.number(),
  })
    .index("by_creator", ["creatorId"])
    .index("by_client", ["clientId"])
    .index("by_ends", ["endsOn"])
    .index("by_organization", ["organizationId"])
    .index("by_organization_and_endsOn", ["organizationId", "endsOn"]),
};
