import { defineTable } from "convex/server";
import { v } from "convex/values";
import { fileDetailsValidator, libraryKindValidator, storedOnValidator } from "./validators";

export const libraryTables = {
  // The content library: one row per file the team has, whether someone uploaded it or an
  // automation made it. Gives each file a short ID ("V12", "C99") people and the agent can
  // name it by, remembers where it came from, and holds its tags and stars.
  libraryItems: defineTable({
    organizationId: v.string(),
    // "V12": a letter for the kind of file (see shortIdLetter) and the team's next number
    // for that letter. Never reused, even after the file is removed.
    shortId: v.string(),
    kind: libraryKindValidator,
    source: v.union(v.literal("upload"), v.literal("automation")),
    title: v.string(),
    // Where the file is: its key inside the team's folder of the bucket when it is there,
    // or else the address the toolkit gave it.
    key: v.optional(v.string()),
    url: v.optional(v.string()),
    // Left on an earlier storage when the team switched servers; missing when `key` is on
    // the team's storage now.
    storedOn: v.optional(storedOnValidator),
    // The upload it is, for an uploaded file.
    uploadId: v.optional(v.id("uploads")),
    // The page a video brought in from a link came from, to name its site ("From YouTube").
    sourceUrl: v.optional(v.string()),
    // The service an upload came from (the upload's source), for the Library's From filter.
    // Missing for one sent from a computer, and on files added before 2026-11-24.
    importedFrom: v.optional(
      v.union(
        v.literal("zoom"),
        v.literal("google_meet"),
        v.literal("microsoft"),
        v.literal("dropbox"),
        v.literal("google_drive"),
        v.literal("onedrive"),
        v.literal("link"),
        // Sent from a chat app, through the upload page the agent sent there.
        v.literal("slack"),
        v.literal("discord"),
        v.literal("telegram"),
        v.literal("teams_chat"),
      ),
    ),
    // For a file an automation made: the run, and the automation's name at the time.
    runId: v.optional(v.id("runs")),
    automationName: v.optional(v.string()),
    // For a clip an automation made for a platform: that platform, such as "TikTok"
    // (one of the Clips platforms, clips.ts).
    platform: v.optional(v.string()),
    // For a thumbnail the Make Thumbnails step made: the platform it is sized for, such as
    // "YouTube" (THUMBNAIL_PLATFORMS in the step catalog), and which version it is.
    thumbnail: v.optional(v.object({ platform: v.string(), version: v.number() })),
    // The file it was made from, such as the episode a clip was cut from.
    parentId: v.optional(v.id("libraryItems")),
    // Part of a carousel: the job that drew it, and which part it is (1, 2, … a slide, 0 the
    // PDF, -1 the zip of every slide). The job's settings hold the slides as text.
    carousel: v.optional(v.object({ jobId: v.id("jobs"), page: v.number() })),
    // The client it is for: copied from the run that made it (or the file it was made
    // from), or set by hand. Left out for the team's own files.
    clientId: v.optional(v.id("clients")),
    details: v.optional(fileDetailsValidator),
    tags: v.array(v.string()),
    // One to five stars, given once a file has been out in the world, so winners are easy
    // to find again.
    rating: v.optional(v.number()),
    // The ID, title, tags and automation on one line, for search (librarySearchText).
    searchText: v.string(),
    // Whether what was said in it can be searched yet. The words are in transcriptPieces.
    transcript: v.optional(
      v.object({
        status: v.union(v.literal("working"), v.literal("ready"), v.literal("failed")),
        jobId: v.optional(v.id("jobs")),
        error: v.optional(v.string()),
        language: v.optional(v.string()),
        at: v.number(),
      }),
    ),
    // Whether the picture model has looked at it, so it can be found by what it shows.
    // The frames are in libraryFrames.
    look: v.optional(
      v.object({
        status: v.union(v.literal("working"), v.literal("ready"), v.literal("failed")),
        jobId: v.optional(v.id("jobs")),
        error: v.optional(v.string()),
        // Short, small faces, little said: it looks like B-Roll (broll.ts looksLikeBroll).
        brollLike: v.optional(v.boolean()),
        // Looks tried again after the toolkit was busy or out of reach (broll.ts LOOK_TRIES).
        tries: v.optional(v.number()),
        at: v.number(),
      }),
    ),
    // Set by a person: use it as B-Roll ("yes") or never ("no"), whatever it looks like.
    broll: v.optional(v.union(v.literal("yes"), v.literal("no"))),
    // A video's own brief, written by a person: pacing and direction ("fast cuts, keep the
    // pricing story, no jokes about the weather"). The AI planning steps follow it, on top
    // of the team's house rules. Files made from it use it too (briefOf).
    brief: v.optional(v.string()),
    // Who brought it in; null for a file an automation made.
    createdBy: v.union(v.null(), v.string()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_organization_and_shortId", ["organizationId", "shortId"])
    .index("by_organization_and_key", ["organizationId", "key"])
    .index("by_organization_and_url", ["organizationId", "url"])
    .index("by_upload", ["uploadId"])
    .index("by_parent", ["parentId"])
    .index("by_carousel", ["carousel.jobId"])
    .index("by_run", ["runId"])
    .index("by_client", ["clientId"])
    .searchIndex("search_text", { searchField: "searchText", filterFields: ["organizationId"] }),

  // What was said in a library file, in pieces of about thirty seconds, so a search lands
  // on the moment ("where did I talk about pricing?").
  transcriptPieces: defineTable({
    organizationId: v.string(),
    itemId: v.id("libraryItems"),
    start: v.number(),
    end: v.number(),
    text: v.string(),
    // Each word with when it is said (text, start, end), for subtitles. Missing on a
    // transcript made before words were kept, and on a caption file.
    words: v.optional(v.array(v.object({ t: v.string(), s: v.number(), e: v.number() }))),
  })
    .index("by_item_and_start", ["itemId", "start"])
    .index("by_organization", ["organizationId"])
    .searchIndex("search_speech", { searchField: "text", filterFields: ["organizationId"] }),

  // What was said in a library file in another language (translations.ts): its subtitle
  // cues, each on the original cue's times, translated once and kept, so captions,
  // downloads and later automations never pay for the same language twice. Made from the
  // file's transcript, so a new transcript drops them (deletePieces).
  translations: defineTable({
    organizationId: v.string(),
    itemId: v.id("libraryItems"),
    // The language's code (automation-core LANGUAGES), such as "es" or "pt-BR".
    language: v.string(),
    status: v.union(v.literal("working"), v.literal("ready"), v.literal("failed")),
    error: v.optional(v.string()),
    // The cues translated so far, in order: s start, e end (seconds), t the words.
    cues: v.array(v.object({ s: v.number(), e: v.number(), t: v.string() })),
    // How many cues there are to translate in all.
    total: v.number(),
    // What asking the model cost, in millionths of a dollar.
    aiSpent: v.number(),
    // Who asked, so the agent server knows who it is answering.
    requestedBy: v.string(),
    at: v.number(),
  })
    .index("by_item_and_language", ["itemId", "language"])
    .index("by_organization", ["organizationId"]),

  // A video's words translated for captions in another language (captionTranslation.ts),
  // each translated word timed from the spoken words it stands for, one list per spoken
  // line. Kept so a video is never translated twice into the same language.
  captionTranslations: defineTable({
    organizationId: v.string(),
    // The video, as spokenWords keys it (lib/moments.ts sourceKey).
    source: v.string(),
    language: v.string(),
    lines: v.array(v.array(v.object({ t: v.string(), s: v.number(), e: v.number() }))),
    aiSpent: v.number(),
    savedAt: v.number(),
  }).index("by_source_and_language", ["organizationId", "source", "language"]),

  // Frames of a library video (or the one picture), as the picture model sees them, so
  // footage can be found by what it shows. `vector` is CLIP ViT-B/32, length 1.
  libraryFrames: defineTable({
    organizationId: v.string(),
    itemId: v.id("libraryItems"),
    time: v.number(),
    // How much of the frame the largest face covers, 0 to 1.
    face: v.number(),
    vector: v.array(v.float64()),
  })
    .index("by_item", ["itemId"])
    .index("by_organization", ["organizationId"])
    .vectorIndex("by_vector", {
      vectorField: "vector",
      dimensions: 512,
      filterFields: ["organizationId"],
    }),

  // Stock searches kept for a day, as Pixabay asks, so the same words are not asked again.
  stockSearches: defineTable({
    site: v.union(v.literal("pixabay"), v.literal("pexels")),
    query: v.string(),
    hits: v.array(
      v.object({
        id: v.string(),
        url: v.string(),
        thumbnail: v.string(),
        page: v.string(),
        by: v.string(),
        title: v.string(),
        duration: v.number(),
        width: v.number(),
        height: v.number(),
      }),
    ),
    at: v.number(),
  }).index("by_site_and_query", ["site", "query"]),

  // A team's stock footage keys, for a dashboard that has none built in. Encrypted.
  stockKeys: defineTable({
    organizationId: v.string(),
    pixabay: v.optional(v.string()),
    pexels: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_organization", ["organizationId"]),

  // The next number for each short ID letter, per team.
  libraryCounters: defineTable({
    organizationId: v.string(),
    letter: v.string(),
    next: v.number(),
  }).index("by_organization_and_letter", ["organizationId", "letter"]),

  // Per-team library settings. A team without a row has the defaults.
  librarySettings: defineTable({
    organizationId: v.string(),
    // Transcribe each new video and sound on the team's own toolkit, so it can be searched.
    searchNewFiles: v.boolean(),
    // When the files a team had before the library were added to it.
    filledAt: v.optional(v.number()),
  }).index("by_organization", ["organizationId"]),
};
