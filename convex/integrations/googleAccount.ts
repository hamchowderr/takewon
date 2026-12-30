import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, internalQuery } from "../_generated/server";
import { accessTokenOf, authAccount, forgetAccount } from "../lib/accountTokens";
import { googleUrls } from "../lib/googleMeet";

/**
 * A linked Google account serves Google Meet and Google Drive alike, so it is let go only
 * once neither uses it.
 */

/** Whether Google Meet or Google Drive still uses this linked Google account. */
export const accountInUse = internalQuery({
  args: { authAccountId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    for (const table of ["googleMeetConnections", "googleDriveConnections"] as const) {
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
 * Lets go of a linked Google account nothing uses any more: tells Google to forget the
 * sign-in (revoking the access token takes back the whole grant) and forgets the account.
 */
export const release = internalAction({
  args: { authAccountId: v.string() },
  handler: async (ctx, args) => {
    if (await ctx.runQuery(internal.integrations.googleAccount.accountInUse, args)) return;
    if (!(await authAccount(ctx, args.authAccountId))) return;
    try {
      const token = await accessTokenOf(ctx, args.authAccountId);
      await fetch(googleUrls().revoke, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }).toString(),
      });
    } catch {
      // The person can also remove the app from their Google account's settings.
    }
    await forgetAccount(ctx, args.authAccountId);
  },
});
