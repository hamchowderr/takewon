import { v } from "convex/values";

/** Table pieces several integrations share: how bringing a file in went. */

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
