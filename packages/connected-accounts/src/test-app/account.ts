import { actionGeneric, mutationGeneric, queryGeneric } from "convex/server";
import { v } from "convex/values";

import { ConnectedAccounts, type Token } from "../client/index.js";
import { api, components } from "./_generated/api.js";

const accounts = new ConnectedAccounts(components.connectedAccounts, {
  marginMs: 60_000,
  leaseMs: 2_000,
  pollMs: 10,
});

const HOUR = 60 * 60_000;

export const store = mutationGeneric({
  args: { key: v.string(), accessToken: v.string(), expiresAt: v.union(v.number(), v.null()) },
  handler: async (ctx, args) => {
    await ctx.db.insert("tokens", { ...args, renewals: 0 });
  },
});

export const read = queryGeneric({
  args: { key: v.string() },
  handler: async (ctx, { key }) =>
    await ctx.db
      .query("tokens")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique(),
});

/** Stands in for the provider: hands out the next token and counts how often it was asked. */
export const renewed = mutationGeneric({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const row = await ctx.db
      .query("tokens")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (!row) throw new Error("No account");
    const renewals = row.renewals + 1;
    const next = { accessToken: `token-${renewals}`, expiresAt: Date.now() + HOUR, renewals };
    await ctx.db.patch(row._id, next);
    return next;
  },
});

/** Takes the lease as a renewal that then crashed would have. */
export const takeLease = mutationGeneric({
  args: { key: v.string(), leaseMs: v.number() },
  handler: async (ctx, args) =>
    await ctx.runMutation(components.connectedAccounts.lock.acquire, args),
});

export const token = actionGeneric({
  args: {
    key: v.string(),
    renewMs: v.optional(v.number()),
    failRenewal: v.optional(v.boolean()),
    marginMs: v.optional(v.number()),
    ignoreLease: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    { key, renewMs, failRenewal, marginMs, ignoreLease },
  ): Promise<Token | null> => {
    const token = await accounts.accessToken(ctx, key, {
      marginMs,
      read: async () => {
        const row = await ctx.runQuery(api.account!.read!, { key });
        return row ? { accessToken: row.accessToken, expiresAt: row.expiresAt } : null;
      },
      renew: async (_current, lease) => {
        // A provider takes a moment to answer, which is when a second call can arrive.
        if (renewMs) await new Promise((done) => setTimeout(done, renewMs));
        if (failRenewal) throw new Error("The provider refused the refresh token.");
        if (!ignoreLease && !(await lease.stillHeld())) throw new Error("Lease lost; not saved.");
        const next = await ctx.runMutation(api.account!.renewed!, { key });
        return { accessToken: next.accessToken, expiresAt: next.expiresAt };
      },
    });
    return token && { accessToken: token.accessToken, expiresAt: token.expiresAt };
  },
});
