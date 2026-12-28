import type { FunctionHandle } from "convex/server";
import { v } from "convex/values";

import { internal } from "./_generated/api.js";
import type { Doc, Id } from "./_generated/dataModel.js";
import { internalMutation, mutation, type MutationCtx, query } from "./_generated/server.js";

// The most items one transaction starts; the rest start in the next one, scheduled at once.
const STARTS_PER_TRANSACTION = 100;

function checkLimit(limit: number, what: string): void {
  if (!Number.isInteger(limit) || limit < 1)
    throw new Error(`${what} must be a whole number of 1 or more.`);
}

async function totals(ctx: MutationCtx): Promise<Doc<"totals">> {
  const row = await ctx.db.query("totals").first();
  if (row) return row;
  const id = await ctx.db.insert("totals", { limit: null, running: 0, clock: 0 });
  return (await ctx.db.get(id))!;
}

async function keyRow(ctx: MutationCtx, key: string): Promise<Doc<"keys"> | null> {
  return await ctx.db
    .query("keys")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
}

/** Saves a key's counts, or removes its row once it has nothing waiting or running. */
async function saveKey(ctx: MutationCtx, row: Doc<"keys">): Promise<void> {
  if (row.running <= 0 && row.waiting <= 0) {
    await ctx.db.delete(row._id);
    return;
  }
  await ctx.db.patch(row._id, {
    limit: row.limit,
    running: Math.max(0, row.running),
    waiting: Math.max(0, row.waiting),
    ready: row.waiting > 0 && row.running < row.limit,
    lastServedAt: row.lastServedAt,
  });
}

/**
 * Starts waiting items while the shared total has room, one per turn: the ready key served
 * longest ago goes first, then moves to the back. A key at its own limit is skipped, so it
 * never holds up another key.
 */
async function pump(ctx: MutationCtx): Promise<void> {
  for (let started = 0; ; started++) {
    const total = await totals(ctx);
    if (total.limit !== null && total.running >= total.limit) return;
    const next = await ctx.db
      .query("keys")
      .withIndex("by_ready_lastServedAt", (q) => q.eq("ready", true))
      .first();
    if (!next) return;
    if (started >= STARTS_PER_TRANSACTION) {
      await ctx.scheduler.runAfter(0, internal.queue.pumpLater, {});
      return;
    }
    const item = await ctx.db
      .query("items")
      .withIndex("by_key_running", (q) => q.eq("key", next.key).eq("running", false))
      .first();
    if (!item) {
      // Its count said something was waiting but nothing is: put the count right.
      await saveKey(ctx, { ...next, waiting: 0 });
      continue;
    }
    // Counts are saved before the app's start runs, in case it releases the item at once.
    const clock = total.clock + 1;
    await ctx.db.patch(total._id, { running: total.running + 1, clock });
    await saveKey(ctx, {
      ...next,
      running: next.running + 1,
      waiting: next.waiting - 1,
      lastServedAt: clock,
    });
    await ctx.db.patch(item._id, { running: true });
    await ctx.runMutation(item.handle as FunctionHandle<"mutation">, {
      itemId: item._id,
      context: item.context,
    });
  }
}

export const pumpLater = internalMutation({
  args: {},
  handler: async (ctx) => {
    await pump(ctx);
  },
});

export const enqueue = mutation({
  args: {
    key: v.string(),
    handle: v.string(),
    context: v.any(),
    limit: v.optional(v.number()),
    // Already running elsewhere, such as work taken in from before the queue was used:
    // counted at once, and the start mutation is not called.
    running: v.optional(v.boolean()),
  },
  returns: v.id("items"),
  handler: async (ctx, args) => {
    if (args.limit !== undefined) checkLimit(args.limit, "A key's limit");
    const running = args.running === true;
    const itemId = await ctx.db.insert("items", {
      key: args.key,
      handle: args.handle,
      context: args.context ?? null,
      running,
    });
    let row = await keyRow(ctx, args.key);
    if (!row) {
      // A key that starts waiting goes ahead of keys that were just served.
      const id = await ctx.db.insert("keys", {
        key: args.key,
        limit: args.limit ?? 1,
        running: 0,
        waiting: 0,
        ready: false,
        lastServedAt: 0,
      });
      row = (await ctx.db.get(id))!;
    }
    let lastServedAt = row.lastServedAt;
    if (running) {
      // Work already running counts as the key's turn, like work the queue started.
      const total = await totals(ctx);
      lastServedAt = total.clock + 1;
      await ctx.db.patch(total._id, { running: total.running + 1, clock: lastServedAt });
    }
    await saveKey(ctx, {
      ...row,
      limit: args.limit ?? row.limit,
      running: row.running + (running ? 1 : 0),
      waiting: row.waiting + (running ? 0 : 1),
      lastServedAt,
    });
    await pump(ctx);
    return itemId;
  },
});

export const release = mutation({
  args: { itemId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("items", args.itemId);
    const item = id ? await ctx.db.get(id) : null;
    if (!item) return false;
    await ctx.db.delete(item._id);
    const row = await keyRow(ctx, item.key);
    if (row) {
      await saveKey(ctx, {
        ...row,
        running: row.running - (item.running ? 1 : 0),
        waiting: row.waiting - (item.running ? 0 : 1),
      });
    }
    if (item.running) {
      const total = await totals(ctx);
      await ctx.db.patch(total._id, { running: Math.max(0, total.running - 1) });
    }
    await pump(ctx);
    return true;
  },
});

export const setLimit = mutation({
  args: { key: v.string(), limit: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    checkLimit(args.limit, "A key's limit");
    const row = await keyRow(ctx, args.key);
    if (row && row.limit !== args.limit) {
      await saveKey(ctx, { ...row, limit: args.limit });
      await pump(ctx);
    }
    return null;
  },
});

export const setGlobalLimit = mutation({
  args: { limit: v.union(v.number(), v.null()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (args.limit !== null) checkLimit(args.limit, "The shared total");
    const total = await totals(ctx);
    if (total.limit !== args.limit) {
      await ctx.db.patch(total._id, { limit: args.limit });
      await pump(ctx);
    }
    return null;
  },
});

/**
 * Every item, waiting or running, oldest first, a page at a time: pass the last item's
 * `createdAt` as `after` for the next page. For an app to check that each item's work
 * still exists and is still going, and to release the ones that ended without a release.
 */
export const listItems = query({
  args: { after: v.optional(v.number()), limit: v.number() },
  returns: v.array(
    v.object({
      itemId: v.string(),
      key: v.string(),
      running: v.boolean(),
      context: v.any(),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    checkLimit(args.limit, "A page's size");
    const items = await ctx.db
      .query("items")
      .withIndex("by_creation_time", (q) =>
        args.after === undefined ? q : q.gt("_creationTime", args.after),
      )
      .take(args.limit);
    return items.map((item) => ({
      itemId: item._id,
      key: item.key,
      running: item.running,
      context: item.context,
      createdAt: item._creationTime,
    }));
  },
});

export const status = query({
  args: { key: v.string() },
  returns: v.object({
    limit: v.union(v.number(), v.null()),
    running: v.number(),
    waiting: v.number(),
    globalLimit: v.union(v.number(), v.null()),
    globalRunning: v.number(),
  }),
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("keys")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();
    const total = await ctx.db.query("totals").first();
    return {
      limit: row?.limit ?? null,
      running: row?.running ?? 0,
      waiting: row?.waiting ?? 0,
      globalLimit: total?.limit ?? null,
      globalRunning: total?.running ?? 0,
    };
  },
});
