import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";

/**
 * When a run finishes, `files.keepFinished` copies its files into the team's folder and
 * lists them in the Library. It is an action, run once: if the backend restarts in the
 * middle of it, nothing starts it again and the run's files never reach the Library. This
 * sweep finds runs whose keep started a while ago and never ended, and starts it again,
 * up to `KEEP_TRIES` times. The second try uses copies the first one already made.
 */

/** A keep not ended this long after it started is taken to have been cut off. */
export const KEEP_AGAIN_AFTER_MS = 15 * 60_000;
/** Times a keep is started again before the run is left as it is. */
export const KEEP_TRIES = 3;
/** Runs started again per sweep. */
const PER_SWEEP = 25;

export const sweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const stalled = await ctx.db
      .query("runs")
      .withIndex("by_keepPending_and_keepTriedAt", (q) =>
        q.eq("keepPending", true).lt("keepTriedAt", now - KEEP_AGAIN_AFTER_MS),
      )
      .take(PER_SWEEP);
    for (const run of stalled) {
      const tries = (run.keepTries ?? 0) + 1;
      if (tries > KEEP_TRIES) {
        console.warn(`Run ${run._id}: its files could not be kept after ${KEEP_TRIES} tries.`);
        await ctx.db.patch(run._id, { keepPending: undefined });
        continue;
      }
      await ctx.db.patch(run._id, { keepTries: tries, keepTriedAt: now });
      await ctx.scheduler.runAfter(0, internal.library.files.keepFinished, {
        runId: run._id,
        again: true,
      });
    }
  },
});
