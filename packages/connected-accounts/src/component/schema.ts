import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // One row while a connected account's token is being renewed. Whoever holds the lease
  // renews; everyone else waits for the new token. A lease past `until` is free to take,
  // so a renewal that crashed holds nobody up for long.
  renewals: defineTable({
    key: v.string(),
    lease: v.string(),
    until: v.number(),
  }).index("by_key", ["key"]),
});
