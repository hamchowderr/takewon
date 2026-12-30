import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// A small app with one connected account, for the component's own tests.
export default defineSchema({
  tokens: defineTable({
    key: v.string(),
    accessToken: v.string(),
    expiresAt: v.union(v.number(), v.null()),
    renewals: v.number(),
  }).index("by_key", ["key"]),
});
