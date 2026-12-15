import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Table pieces several integrations share: a started sign-in, and how bringing a file in
 * went.
 */

/** A sign-in someone started from Settings, matched when the service sends them back. */
export const linkStartTable = () =>
  defineTable({
    nonce: v.string(),
    organizationId: v.string(),
    userId: v.string(),
    createdAt: v.number(),
  })
    .index("by_nonce", ["nonce"])
    .index("by_organization", ["organizationId"]);

/**
 * Where a file being brought in stands. "duplicate": it was already in Uploads some other
 * way (uploadId points at it), so it was not brought in again.
 */
export const importStatus = v.union(
  v.literal("importing"),
  v.literal("done"),
  v.literal("failed"),
  v.literal("duplicate"),
);

/** The upload a file became, the toolkit job bringing it in, and why it failed. */
export const importResult = {
  uploadId: v.optional(v.id("uploads")),
  jobId: v.optional(v.id("jobs")),
  error: v.optional(v.string()),
};
