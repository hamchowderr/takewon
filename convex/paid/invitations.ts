import { components } from "../_generated/api";
import { query } from "../_generated/server";
import { getCaller } from "../lib/caller";
import { requireEmailVerification } from "../lib/signInOptions";

/**
 * The teams waiting for the signed-in person: invitations sent to their email address
 * that are still open. Shown on the first setup step to someone who signed up without the
 * invitation's link. Where this copy checks email addresses, only once theirs is checked,
 * so nobody sees a team's invitation for an address they don't own.
 */
export const waitingForMe = query({
  args: {},
  handler: async (ctx) => {
    const caller = await getCaller(ctx);
    if (!caller) return [];
    if (requireEmailVerification() && caller.emailVerified !== true) return [];
    return await ctx.runQuery(components.betterAuth.members.invitationsFor, {
      email: caller.email,
    });
  },
});
