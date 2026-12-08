import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// A small app that uses the queue, for the component's own tests.
export default defineSchema({
  started: defineTable({ itemId: v.string(), label: v.string() }).index("by_label", ["label"]),
});
