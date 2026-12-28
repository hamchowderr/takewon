import {
  type FunctionReference,
  internalMutationGeneric,
  mutationGeneric,
  queryGeneric,
} from "convex/server";
import { v } from "convex/values";

import { FairQueue, vStartArgs } from "../client/index.js";
import { components, internal } from "./_generated/api.js";

const queue = new FairQueue(components.fairQueue);
const startRef = internal.work!.start as FunctionReference<
  "mutation",
  "internal",
  { itemId: string; context: { label: string } }
>;

export const start = internalMutationGeneric({
  args: vStartArgs(v.object({ label: v.string() })),
  handler: async (ctx, { itemId, context }) => {
    await ctx.db.insert("started", { itemId, label: context.label });
  },
});

export const add = mutationGeneric({
  args: { key: v.string(), label: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) =>
    await queue.enqueue(ctx, startRef, { label: args.label }, { key: args.key, limit: args.limit }),
});

export const addRunning = mutationGeneric({
  args: { key: v.string(), label: v.string() },
  handler: async (ctx, args) => {
    const itemId = await queue.enqueue(
      ctx,
      startRef,
      { label: args.label },
      { key: args.key, running: true },
    );
    await ctx.db.insert("started", { itemId, label: args.label });
  },
});

export const done = mutationGeneric({
  args: { label: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("started")
      .withIndex("by_label", (q) => q.eq("label", args.label))
      .unique();
    return row ? await queue.release(ctx, row.itemId) : false;
  },
});

export const cancel = mutationGeneric({
  args: { itemId: v.string() },
  handler: async (ctx, args) => await queue.release(ctx, args.itemId),
});

export const setLimit = mutationGeneric({
  args: { key: v.string(), limit: v.number() },
  handler: async (ctx, args) => await queue.setLimit(ctx, args.key, args.limit),
});

export const setTotal = mutationGeneric({
  args: { limit: v.union(v.number(), v.null()) },
  handler: async (ctx, args) => await queue.setGlobalLimit(ctx, args.limit),
});

export const started = queryGeneric({
  args: {},
  handler: async (ctx) => (await ctx.db.query("started").collect()).map((row) => row.label),
});

export const status = queryGeneric({
  args: { key: v.string() },
  handler: async (ctx, args) => await queue.status(ctx, args.key),
});

export const items = queryGeneric({
  args: { after: v.optional(v.number()), limit: v.number() },
  handler: async (ctx, args) => await queue.listItems(ctx, args),
});
