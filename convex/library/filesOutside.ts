import {} from "@takewon/automation-core";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation } from "../_generated/server";
import { bucketOf as bucketFor } from "../lib/bucket";
import { fileDetailsValidator } from "../tables/validators";
import { READ_AGAIN_AFTER_MS, READ_PER_VISIT, keptFileValidator } from "../lib/teamFiles";

export const keepListing = internalMutation({
  args: {
    organizationId: v.string(),
    prefix: v.string(),
    folders: v.array(v.object({ key: v.string(), name: v.string() })),
    files: v.array(keptFileValidator),
    next: v.union(v.null(), v.string()),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("folderListings")
      .withIndex("by_organization_and_prefix", (q) =>
        q.eq("organizationId", args.organizationId).eq("prefix", args.prefix),
      )
      .unique();
    const fields = { ...args, readAt: Date.now() };
    if (row) await ctx.db.replace(row._id, fields);
    else await ctx.db.insert("folderListings", fields);
  },
});

/**
 * For files that did not come through this app (uploads are skipped): returns the details
 * already read, and marks the ones still to read as taken so two visits never read the same
 * file twice.
 */
export const claimOutside = internalMutation({
  args: {
    organizationId: v.string(),
    files: v.array(v.object({ key: v.string(), etag: v.string() })),
  },
  handler: async (ctx, args) => {
    const details: Record<string, Doc<"uploads">["details"]> = {};
    const fresh: { key: string; etag: string }[] = [];
    const toolkit = await ctx.db
      .query("toolkitConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .first();
    const now = Date.now();
    for (const file of args.files) {
      // A file that came through this app keeps its details on its upload.
      const upload = await ctx.db
        .query("uploads")
        .withIndex("by_organization_and_key", (q) =>
          q.eq("organizationId", args.organizationId).eq("key", file.key),
        )
        .first();
      if (upload) continue;
      const row = await ctx.db
        .query("bucketFiles")
        .withIndex("by_organization_and_key", (q) =>
          q.eq("organizationId", args.organizationId).eq("key", file.key),
        )
        .first();
      if (row && row.etag === file.etag && row.details) {
        details[file.key] = row.details;
        continue;
      }
      if (!toolkit || fresh.length >= READ_PER_VISIT) continue;
      if (row && row.etag === file.etag && now - row.askedAt < READ_AGAIN_AFTER_MS) continue;
      if (row) await ctx.db.patch(row._id, { etag: file.etag, details: undefined, askedAt: now });
      else {
        await ctx.db.insert("bucketFiles", {
          organizationId: args.organizationId,
          ...file,
          askedAt: now,
        });
      }
      fresh.push(file);
    }
    return { details, fresh };
  },
});

export const saveOutside = internalMutation({
  args: {
    organizationId: v.string(),
    key: v.string(),
    etag: v.string(),
    details: fileDetailsValidator,
  },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("bucketFiles")
      .withIndex("by_organization_and_key", (q) =>
        q.eq("organizationId", args.organizationId).eq("key", args.key),
      )
      .first();
    // A file moved or replaced while it was being read keeps nothing from the old read.
    if (row && row.etag === args.etag) await ctx.db.patch(row._id, { details: args.details });
  },
});
