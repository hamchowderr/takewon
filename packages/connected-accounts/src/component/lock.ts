import { v } from "convex/values";

import { mutation, query } from "./_generated/server.js";

/**
 * Takes the right to renew a key's token for `leaseMs`. Gives back the lease to release
 * later, or how long the current holder has left when someone else is renewing.
 */
export const acquire = mutation({
  args: { key: v.string(), leaseMs: v.number() },
  returns: v.union(
    v.object({ lease: v.string() }),
    v.object({ lease: v.null(), heldForMs: v.number() }),
  ),
  handler: async (ctx, { key, leaseMs }) => {
    if (!(leaseMs > 0)) throw new Error("leaseMs must be more than 0.");
    const now = Date.now();
    const held = await ctx.db
      .query("renewals")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (held && held.until > now) return { lease: null, heldForMs: held.until - now };
    const lease = crypto.randomUUID();
    if (held) await ctx.db.patch(held._id, { lease, until: now + leaseMs });
    else await ctx.db.insert("renewals", { key, lease, until: now + leaseMs });
    return { lease };
  },
});

/** Gives a lease back. Does nothing when it has already run out and been taken. */
export const release = mutation({
  args: { key: v.string(), lease: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { key, lease }) => {
    const held = await ctx.db
      .query("renewals")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (!held || held.lease !== lease) return false;
    await ctx.db.delete(held._id);
    return true;
  },
});

/** Whether a lease is still the one holding the key, so a renewal can check before it saves. */
export const holds = query({
  args: { key: v.string(), lease: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { key, lease }) => {
    const held = await ctx.db
      .query("renewals")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    return !!held && held.lease === lease && held.until > Date.now();
  },
});
