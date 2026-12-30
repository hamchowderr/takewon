import { defineTable } from "convex/server";
import { v } from "convex/values";

export const stylesTables = {
  // A sample video being studied for its look, once: the toolkit takes
  // a sheet of frames and finds its cuts, then the model looks at the sheet one time and
  // its answer waits here as a proposal until someone names and saves it.
  // The latest previews of Style Library effects, drawn on a few seconds of one of the
  // team's videos (stylePreviews.ts): a cut job, then a draw job.
  stylePreviews: defineTable({
    organizationId: v.string(),
    entryId: v.string(),
    version: v.number(),
    uploadId: v.id("uploads"),
    sourceName: v.string(),
    status: v.union(v.literal("working"), v.literal("ready"), v.literal("failed")),
    cutJobId: v.id("jobs"),
    drawJobId: v.optional(v.id("jobs")),
    videoUrl: v.optional(v.string()),
    error: v.optional(v.string()),
    createdBy: v.string(),
    at: v.number(),
  }).index("by_organization_and_entry", ["organizationId", "entryId"]),

  lookStudies: defineTable({
    organizationId: v.string(),
    uploadId: v.id("uploads"),
    sourceName: v.string(),
    status: v.union(
      v.literal("working"),
      v.literal("ready"),
      v.literal("failed"),
      // Saved as a look, or put away: no longer shown.
      v.literal("closed"),
    ),
    sheetJobId: v.id("jobs"),
    cutsJobId: v.optional(v.id("jobs")),
    // A small copy of the sample, for a model that watches video (LOOK_MODEL on the agent).
    clipJobId: v.optional(v.id("jobs")),
    clipUrl: v.optional(v.string()),
    // The caption's spot cropped as raw pixels, to measure its exact colours.
    measureJobId: v.optional(v.id("jobs")),
    // Parts (sheetJobId, cutsJobId, clipJobId) waiting to be sent again after a busy or
    // unreachable toolkit failed them, and how many times parts were sent again.
    resending: v.optional(v.array(v.string())),
    resends: v.optional(v.number()),
    width: v.number(),
    height: v.number(),
    duration: v.number(),
    sheetUrl: v.optional(v.string()),
    shotSeconds: v.optional(v.number()),
    proposal: v.optional(v.any()),
    error: v.optional(v.string()),
    // Set when the style setup studies it as one of a team's example videos: the set it
    // belongs to. Left out for Copy a Look.
    styleSetupBatch: v.optional(v.string()),
    createdBy: v.string(),
    at: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_style_setup_batch", ["styleSetupBatch"]),

  // A team's saved looks, which the Match A Saved Look step puts videos into with plain
  // FFmpeg. `frame` is a FrameLook (step-catalog looks.ts); its captions are a team
  // caption style of the same name, kept with the team's other caption styles.
  // The Style Library's saved entries (packages/style-library): effects, styles and kits a
  // person, team or client made. Takewon's own entries are in code, not here. Steps point at
  // an entry by "saved:<id>"; a person's entries are theirs within this team only.
  styleEntries: defineTable({
    organizationId: v.string(),
    level: v.union(v.literal("profile"), v.literal("team"), v.literal("client")),
    userId: v.optional(v.string()),
    clientId: v.optional(v.id("clients")),
    kind: v.string(),
    kitKind: v.optional(v.string()),
    name: v.string(),
    summary: v.string(),
    whenToUse: v.string(),
    whenNotTo: v.string(),
    tags: v.array(v.string()),
    status: v.union(v.literal("draft"), v.literal("approved")),
    version: v.number(),
    // Settings by kind, as the package's StyleEntry body.
    body: v.any(),
    preview: v.optional(
      v.object({ poster: v.optional(v.string()), video: v.optional(v.string()) }),
    ),
    assets: v.optional(v.array(v.object({ name: v.string(), licence: v.string() }))),
    createdBy: v.string(),
    approvedBy: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_organization_and_kind", ["organizationId", "kind"]),
  // Every earlier version of a saved entry, so one can be put back and a run can name the
  // version it used.
  styleEntryVersions: defineTable({
    organizationId: v.string(),
    entryId: v.id("styleEntries"),
    version: v.number(),
    name: v.string(),
    body: v.any(),
    savedBy: v.string(),
    at: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_entry_and_version", ["entryId", "version"]),
  teamLooks: defineTable({
    organizationId: v.string(),
    name: v.string(),
    frame: v.object({
      shape: v.union(v.literal("vertical"), v.literal("wide"), v.literal("square")),
      fill: v.union(v.literal("crop"), v.literal("blur"), v.literal("bars")),
      brightness: v.number(),
      contrast: v.number(),
      saturation: v.number(),
      warmth: v.number(),
      // The team's own colour table (a .cube LUT): the link the toolkit downloads.
      lut: v.optional(v.string()),
    }),
    // That LUT's file in this backend's storage (lookLuts.ts), deleted with the look.
    lutFile: v.optional(v.id("_storage")),
    captionStyle: v.optional(v.string()),
    shotSeconds: v.optional(v.number()),
    notes: v.string(),
    sourceName: v.string(),
    sheetUrl: v.optional(v.string()),
    createdBy: v.string(),
    at: v.number(),
  }).index("by_organization", ["organizationId"]),
};
