import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, internalQuery } from "../_generated/server";
import { accessTokenOf, authAccount, forgetAccount } from "../lib/accountTokens";
import { graphBase } from "../lib/microsoftGraph";

/**
 * A linked Microsoft account serves Microsoft 365 recordings and OneDrive files alike, so
 * it is let go only once neither uses it.
 */

/** Whether Microsoft 365 recordings or OneDrive still use this linked Microsoft account. */
export const accountInUse = internalQuery({
  args: { authAccountId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    for (const table of ["microsoftConnections", "oneDriveConnections"] as const) {
      const one = await ctx.db
        .query(table)
        .withIndex("by_auth_account", (q) => q.eq("authAccountId", args.authAccountId))
        .first();
      if (one) return true;
    }
    return false;
  },
});

/**
 * After a connection is removed or replaced: asks Microsoft to stop its watch on the
 * OneDrive, then forgets the linked account once nothing uses it. Microsoft has no way
 * to take back a sign-in from here; the person can remove the app from their account.
 */
export const letGo = internalAction({
  args: { authAccountId: v.string(), subscriptionId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (!(await authAccount(ctx, args.authAccountId))) return;
    if (args.subscriptionId) {
      try {
        const token = await accessTokenOf(ctx, args.authAccountId);
        await fetch(`${graphBase()}/subscriptions/${encodeURIComponent(args.subscriptionId)}`, {
          method: "DELETE",
          headers: { authorization: `Bearer ${token}` },
        });
      } catch {
        // A watch nobody renews ends by itself within a month.
      }
    }
    const inUse = await ctx.runQuery(internal.integrations.microsoftAccount.accountInUse, {
      authAccountId: args.authAccountId,
    });
    if (!inUse) await forgetAccount(ctx, args.authAccountId);
  },
});
