import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { reuseKeyOf } from "../lib/knownResults";

/**
 * Gives finished jobs from before lib/knownResults.ts their reuse key, a page at a time,
 * so a file transcribed then is not transcribed again either. Run once per backend:
 *   npx convex run automations/knownResults:addKeys '{"paginationOpts":{"numItems":200,"cursor":null}}'
 * Each page starts the next until all are done. Returns how many jobs got a key.
 */
export const addKeys = internalMutation({
  args: { paginationOpts: paginationOptsValidator },
  returns: v.number(),
  handler: async (ctx, args) => {
    const page = await ctx.db
      .query("jobs")
      .withIndex("by_status", (q) => q.eq("status", "done"))
      .paginate(args.paginationOpts);
    let keyed = 0;
    for (const job of page.page) {
      if (job.reuseKey) continue;
      const reuseKey = await reuseKeyOf(job.stepId, job.input);
      if (!reuseKey) continue;
      await ctx.db.patch(job._id, { reuseKey });
      keyed += 1;
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.automations.knownResults.addKeys, {
        paginationOpts: { numItems: args.paginationOpts.numItems, cursor: page.continueCursor },
      });
    }
    return keyed;
  },
});
