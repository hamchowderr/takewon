import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // One piece of work. It waits until its key has room and the shared total allows, then
  // the app's start mutation is called and it counts as running until the app releases it.
  items: defineTable({
    key: v.string(),
    handle: v.string(),
    context: v.any(),
    running: v.boolean(),
  }).index("by_key_running", ["key", "running"]),

  // One row per key with work waiting or running; removed once it has neither.
  keys: defineTable({
    key: v.string(),
    limit: v.number(),
    running: v.number(),
    waiting: v.number(),
    // Has work waiting and room for it, so it can be given a turn.
    ready: v.boolean(),
    // When it was last given a turn; the oldest goes next, and a new key starts at 0.
    lastServedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_ready_lastServedAt", ["ready", "lastServedAt"]),

  // The single row with the shared total, if any, and how much is running under it.
  totals: defineTable({
    limit: v.union(v.number(), v.null()),
    running: v.number(),
    clock: v.number(),
  }),
});
