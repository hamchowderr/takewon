import { defineTable } from "convex/server";
import { v } from "convex/values";
import { fileDetailsValidator, storedOnValidator } from "./validators";

export const filesTables = {
  // What the toolkit read from a file that reached the bucket without going through this
  // app (dropped in by another tool, or made by a step). Uploads keep theirs on the upload.
  bucketFiles: defineTable({
    organizationId: v.string(),
    key: v.string(),
    // The contents these details were read from. A file replaced under the same name is
    // read again.
    etag: v.string(),
    // Missing while the read is under way, or when the toolkit could not read the file.
    details: v.optional(fileDetailsValidator),
    askedAt: v.number(),
  }).index("by_organization_and_key", ["organizationId", "key"]),

  // The last listing of one folder on the Files page, shown at once on the next visit while
  // the bucket is read again (files.list keeps it fresh). Only the first page, without the
  // details read from each file, which the page adds from uploads and bucketFiles.
  folderListings: defineTable({
    organizationId: v.string(),
    prefix: v.string(),
    folders: v.array(v.object({ key: v.string(), name: v.string() })),
    files: v.array(
      v.object({
        key: v.string(),
        name: v.string(),
        size: v.number(),
        lastModified: v.number(),
        kind: v.union(
          v.literal("video"),
          v.literal("audio"),
          v.literal("image"),
          v.literal("other"),
        ),
        uploadId: v.union(v.null(), v.id("uploads")),
        platform: v.union(v.null(), v.string()),
        usedAs: v.union(
          v.null(),
          v.literal("logo"),
          v.literal("music"),
          v.literal("card"),
          v.literal("intro"),
          v.literal("outro"),
        ),
      }),
    ),
    next: v.union(v.null(), v.string()),
    readAt: v.number(),
  }).index("by_organization_and_prefix", ["organizationId", "prefix"]),

  // Files people upload from the browser. The bytes go straight to the team's bucket;
  // this row only records where they are.
  uploads: defineTable({
    organizationId: v.string(),
    key: v.string(),
    // Left on an earlier storage when the team switched servers; missing when it is on
    // the team's storage now.
    storedOn: v.optional(storedOnValidator),
    fileName: v.string(),
    contentType: v.string(),
    size: v.number(),
    status: v.union(v.literal("uploading"), v.literal("ready")),
    createdBy: v.string(),
    // "brand" for a logo or a music track added in Settings. Those are kept to be used
    // by steps, so they never start an automation. "recording" for a page recording the
    // agent made for a storyboard take: in the library, but it starts no automation either
    // (it has no voice to transcribe, and it is material for an edit). "chat" for a file
    // attached in the agent chat: in Uploads/Chat/ and the library, starting nothing.
    purpose: v.optional(v.union(v.literal("brand"), v.literal("recording"), v.literal("chat"))),
    // Where the file came from, when it was not the browser: a meeting recording brought
    // in from a connected Zoom or Google account.
    source: v.optional(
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
    // The page a video brought in from a link came from.
    sourceUrl: v.optional(v.string()),
    // Who shared a meeting recording brought in from someone else's Drive.
    sharedBy: v.optional(v.string()),
    // Read from the file by the toolkit once the upload finishes. Missing while that is
    // still to happen, or when the toolkit could not read the file.
    details: v.optional(fileDetailsValidator),
    // The file's fingerprint (lib/fingerprint.ts), read once it is in the bucket.
    fingerprint: v.optional(v.string()),
    // An earlier upload of the very same file: what was worked out for it (its words and
    // transcript) is copied over rather than done again (sameFiles.ts).
    sameAs: v.optional(v.id("uploads")),
    // The bucket's id for a file being sent in parts (a big file), until they are joined.
    partsUploadId: v.optional(v.string()),
    // Automations that run on every upload, unticked for this one when it was sent.
    skipAutomations: v.optional(v.array(v.id("automations"))),
    // "Brand: Me" picked when it was sent: the runs it starts that are not for a client
    // use this person's own kit over the team's.
    brandUserId: v.optional(v.string()),
    // The edit style picked for this upload: an Edit In A Style step that picks no style
    // uses it ahead of the team's default.
    editStyle: v.optional(
      v.object({
        id: v.string(),
        strength: v.union(v.literal("light"), v.literal("normal"), v.literal("strong")),
      }),
    ),
  })
    .index("by_organization", ["organizationId"])
    // Finds the upload behind a file in the bucket, for the Files page.
    .index("by_organization_and_key", ["organizationId", "key"])
    // Finds an upload of the very same file, so a meeting recording is not brought in twice.
    .index("by_organization_and_size", ["organizationId", "size"]),
};
