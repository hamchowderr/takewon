import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { toolkitPool } from "../pools";

/**
 * Asks the toolkit to cancel a job that was handed to it, so the work stops and its worker
 * is free for other teams' jobs. A job still being handed over has no toolkit id yet: it
 * is marked, and asked about once the toolkit's answer brings the id (markRunning).
 */
export async function stopOnToolkit(ctx: MutationCtx, job: Doc<"jobs">): Promise<void> {
  await ctx.db.patch(job._id, { stopOnToolkit: true });
  if (!job.toolkitJobId) return;
  await toolkitPool.enqueueAction(
    ctx,
    internal.automations.jobs.cancelOnToolkit,
    { jobId: job._id },
    { retry: true },
  );
}
