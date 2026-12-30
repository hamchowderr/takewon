import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
  calendarPostStatus,
  cutValidator,
  deliverableKindValidator,
  deliverableStatusValidator,
  sceneValidator,
  takePartValidator,
  walkStepValidator,
} from "./validators";

export const projectsTables = {
  // A workflow: a chain of linked automations with a name, a kind of work, a client, and
  // one review for the whole chain (automation-core workflows.ts). The automations are
  // the chain around those stored here, so links made later join it by themselves.
  workflows: defineTable({
    organizationId: v.string(),
    name: v.string(),
    kind: v.union(v.literal("client"), v.literal("ugc"), v.literal("own"), v.literal("quick")),
    automationIds: v.array(v.id("automations")),
    clientId: v.optional(v.id("clients")),
    // Same settings as an Approval step, plus whether the review happens at all.
    review: v.object({
      on: v.boolean(),
      reviewers: v.array(v.string()),
      timeLimit: v.optional(v.number()),
      timeLimitUnit: v.optional(v.union(v.literal("hours"), v.literal("days"))),
      whenTimeUp: v.optional(v.union(v.literal("reject"), v.literal("approve"))),
    }),
    createdBy: v.string(),
    updatedAt: v.number(),
  }).index("by_organization", ["organizationId"]),

  // A project: one piece of work, such as an episode, with a slot for each thing to
  // deliver. A package picked when it was made decides the slots it starts with.
  projects: defineTable({
    organizationId: v.string(),
    clientId: v.optional(v.id("clients")),
    name: v.string(),
    // The package it started from, such as "video_podcast".
    package: v.string(),
    // The review room its slots go to when a version is added. Opened the first time.
    reviewId: v.optional(v.id("reviews")),
    createdBy: v.string(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_client", ["clientId"])
    .index("by_review", ["reviewId"]),

  // One thing a project delivers, such as "Short 3" or "Episode thumbnail". It starts
  // empty; each file put in it is a new version, which goes to the project's review room.
  deliverables: defineTable({
    projectId: v.id("projects"),
    organizationId: v.string(),
    kind: deliverableKindValidator,
    label: v.string(),
    // Its place in the project's list.
    order: v.number(),
    status: deliverableStatusValidator,
    versions: v.array(
      v.object({
        url: v.string(),
        // The person who added it; null when a run did.
        addedBy: v.union(v.null(), v.string()),
        addedAt: v.number(),
      }),
    ),
    // Its clip in the project's review room, once it has a version.
    clipId: v.optional(v.id("reviewClips")),
    // When it is due, set on the content calendar. Left out: no due date yet.
    dueAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_organization_and_dueAt", ["organizationId", "dueAt"])
    .index("by_clip", ["clipId"])
    .index("by_organization_and_status", ["organizationId", "status"]),

  // A storyboard: the video planned line by line before it is made. A project has at most
  // one, and so does each upload: the draft made from what was said in it, a line for every
  // sentence with its own clip. Its chapters and takes are kept in their own tables below.
  storyboards: defineTable({
    organizationId: v.string(),
    // The project it plans. Left out on an upload's draft.
    projectId: v.optional(v.id("projects")),
    // The upload it was drafted from. Left out on a project's storyboard.
    libraryItemId: v.optional(v.id("libraryItems")),
    aspect: v.union(v.literal("16:9"), v.literal("9:16"), v.literal("1:1"), v.literal("4:5")),
    // Where its lines came from, such as "From the page AI-Assisted Development, Part 1".
    source: v.optional(v.string()),
    // The videos the storyboard is cut into, such as "Short lessons" on "YouTube · 16:9".
    cuts: v.array(cutValidator),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_library_item", ["libraryItemId"])
    .index("by_organization", ["organizationId"]),

  storyboardChapters: defineTable({
    storyboardId: v.id("storyboards"),
    organizationId: v.string(),
    title: v.string(),
    order: v.number(),
  })
    .index("by_storyboard", ["storyboardId"])
    .index("by_organization", ["organizationId"]),

  // One line of the video: what is said, the scene it is shown in, what goes into it
  // (you on camera, a graphic, a page recording, your screen) and the file for each part
  // once it is in. A file is a link or a pointer to one of the team's uploads.
  storyboardTakes: defineTable({
    storyboardId: v.id("storyboards"),
    chapterId: v.id("storyboardChapters"),
    organizationId: v.string(),
    order: v.number(),
    line: v.string(),
    scene: sceneValidator,
    parts: v.array(takePartValidator),
    files: v.object({
      you: v.optional(v.string()),
      graphic: v.optional(v.string()),
      recording: v.optional(v.string()),
      screen: v.optional(v.string()),
    }),
  })
    .index("by_storyboard", ["storyboardId"])
    .index("by_chapter", ["chapterId"])
    .index("by_organization", ["organizationId"]),

  // A take's page recording (convex/library/pageRecordings.ts): the page it starts on, what to
  // show, the saved sign-in to open it with, and the click path the agent worked out, kept
  // so the take can be recorded again the same way. One row per take, the latest.
  takeRecordings: defineTable({
    organizationId: v.string(),
    storyboardId: v.id("storyboards"),
    takeId: v.id("storyboardTakes"),
    url: v.string(),
    notes: v.string(),
    signInId: v.optional(v.id("recordingSignIns")),
    // Set once a take has been recorded. Recording again with the same path plays these.
    steps: v.optional(v.array(walkStepValidator)),
    // "finding" and "found": a take given no address, whose page the agent searches for
    // and the person checks before it is recorded. "asking": the line is about the
    // person's own site and nothing says which, so the take asks them.
    status: v.union(
      v.literal("queued"),
      v.literal("finding"),
      v.literal("found"),
      v.literal("asking"),
      v.literal("recording"),
      v.literal("saving"),
      v.literal("done"),
      v.literal("failed"),
    ),
    // For a page the agent found: a picture of it and its title, and pages turned down.
    previewId: v.optional(v.id("_storage")),
    pageTitle: v.optional(v.string()),
    avoid: v.optional(v.array(v.string())),
    // The site the person said the line is about, answering "Which site is this about?".
    // Sent with the next search, which keeps it in their Knowledge (the team's, if shared).
    site: v.optional(v.object({ url: v.string(), share: v.boolean() })),
    // Why it was not recorded, in words a person can act on.
    problem: v.optional(v.string()),
    // The finished video, one of the team's uploads.
    uploadId: v.optional(v.id("uploads")),
    durationMs: v.optional(v.number()),
    // Whether this one plays the saved path (true) or has the agent work one out.
    again: v.boolean(),
    requestedBy: v.string(),
    updatedAt: v.number(),
  })
    .index("by_take", ["takeId"])
    .index("by_storyboard", ["storyboardId"])
    .index("by_organization", ["organizationId"]),

  // A team's saved sign-in for page recordings: a site someone signed in to once, kept as a
  // named Firecrawl profile (cookies, local storage). The password never comes here.
  recordingSignIns: defineTable({
    organizationId: v.string(),
    name: v.string(),
    url: v.string(),
    // The Firecrawl profile it is kept as (lib/pageRecording.ts profileName).
    profile: v.string(),
    status: v.union(v.literal("signing_in"), v.literal("saved")),
    // The Firecrawl session someone is signing in with, while they are.
    sessionId: v.optional(v.string()),
    savedAt: v.optional(v.number()),
    // Whose sign-in it is. Only they record with it, unless they share it with the team
    // (a team account everyone may use). Left out: theirs alone.
    createdBy: v.string(),
    shared: v.optional(v.boolean()),
  }).index("by_organization", ["organizationId"]),

  // A storyboard made into one finished video: each take made in its scene, then the
  // takes joined in order. Its file goes to Files once it is made.
  storyboardVideos: defineTable({
    organizationId: v.string(),
    storyboardId: v.id("storyboards"),
    // Only this chapter. Left out when it is the whole storyboard.
    chapterId: v.optional(v.id("storyboardChapters")),
    title: v.string(),
    aspect: v.union(v.literal("16:9"), v.literal("9:16"), v.literal("1:1"), v.literal("4:5")),
    status: v.union(v.literal("working"), v.literal("done"), v.literal("failed")),
    // Each take going in, by its number in the storyboard, and the job that makes it.
    takes: v.array(v.object({ number: v.number(), jobId: v.id("jobs") })),
    // Takes left out because a file they need is not in yet, by number.
    skipped: v.array(v.number()),
    // Takes shown Full Screen because what goes beside you is not in yet, by number.
    plain: v.array(v.number()),
    // The job that joins the takes, once they are all made.
    joinJobId: v.optional(v.id("jobs")),
    // The finished file, once it is in Files.
    libraryItemId: v.optional(v.id("libraryItems")),
    url: v.optional(v.string()),
    error: v.optional(v.string()),
    startedBy: v.string(),
    finishedAt: v.optional(v.number()),
  })
    .index("by_storyboard", ["storyboardId"])
    .index("by_organization", ["organizationId"]),

  // A post planned on the content calendar: what goes out, where, and when. With no time
  // it waits in the calendar's side list; queued ones fill the team's repeating slots.
  // Nothing is posted for the team yet, so "posted" is set by hand.
  calendarPosts: defineTable({
    organizationId: v.string(),
    title: v.string(),
    // A posting app id from automation-core's CALENDAR_PLATFORMS, such as "instagram".
    platform: v.string(),
    // When it goes out. Null: not scheduled.
    at: v.union(v.null(), v.number()),
    // Waiting for the next free slot for its platform. Queue order is queuedAt.
    queued: v.boolean(),
    queuedAt: v.number(),
    // The repeating slot that placed it, while it keeps that slot's time.
    slotId: v.optional(v.id("calendarSlots")),
    // Posting is by hand: someone approves it, posts it themselves, then marks it posted.
    status: calendarPostStatus,
    // When it was marked posted.
    postedAt: v.optional(v.number()),
    // The file it posts, from the library.
    libraryItemId: v.optional(v.id("libraryItems")),
    clientId: v.optional(v.id("clients")),
    createdBy: v.string(),
    updatedAt: v.number(),
  })
    .index("by_organization_and_at", ["organizationId", "at"])
    .index("by_slot", ["slotId"])
    .index("by_libraryItem", ["libraryItemId"])
    .index("by_client", ["clientId"])
    .index("by_organization_and_postedAt", ["organizationId", "postedAt"]),

  // A repeating time on the calendar, such as "Mondays at 10:00 for Instagram". Queued
  // posts for its platform fill its next free times.
  calendarSlots: defineTable({
    organizationId: v.string(),
    weekday: v.number(),
    time: v.string(),
    timeZone: v.string(),
    platform: v.string(),
    // Kept for one client's posts. Left out: anyone's.
    clientId: v.optional(v.id("clients")),
    createdBy: v.string(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_client", ["clientId"]),
};
