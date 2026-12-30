import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, internalQuery } from "../_generated/server";
import { accessTokenOf, authAccount, forgetAccount } from "../lib/accountTokens";
import { basicAuth, oauthBase, ready } from "../lib/zoomApp/app";

/** Whether a Zoom connection still uses this linked Zoom account. */
export const accountInUse = internalQuery({
  args: { authAccountId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) =>
    (await ctx.db
      .query("zoomConnections")
      .withIndex("by_auth_account", (q) => q.eq("authAccountId", args.authAccountId))
      .first()) !== null,
});

/**
 * After a Zoom connection is removed or replaced: once nothing uses the linked account,
 * tells Zoom to take the app's sign-in back (unless the person already removed the app)
 * and forgets the account.
 */
export const letGo = internalAction({
  args: {
    authAccountId: v.string(),
    wholeAccount: v.optional(v.boolean()),
    revoke: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    if (!(await authAccount(ctx, args.authAccountId))) return;
    const inUse = await ctx.runQuery(internal.integrations.zoomAccount.accountInUse, {
      authAccountId: args.authAccountId,
    });
    if (inUse) return;
    if (args.revoke !== false && ready(args.wholeAccount)) {
      try {
        const token = await accessTokenOf(ctx, args.authAccountId);
        await fetch(`${oauthBase()}/oauth/revoke?token=${encodeURIComponent(token)}`, {
          method: "POST",
          headers: { authorization: basicAuth(args.wholeAccount) },
        });
      } catch {
        // Zoom forgets an unused sign-in after 90 days anyway.
      }
    }
    await forgetAccount(ctx, args.authAccountId);
  },
});
