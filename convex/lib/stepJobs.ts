// Queuing a step's toolkit jobs, and the limits on how many one step queues.
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { enqueueJob } from "./queue";

// One step may fan out over this many incoming files at most.
export const MAX_JOBS_PER_STEP = 100;

// A pause must last this long, and be this quiet, to count as a place to cut.
export const PAUSE_SECONDS = 0.4;
export const PAUSE_NOISE = "-30dB";
// One "clips" step takes this many videos at most.
export const MAX_VIDEOS_PER_CLIPS_STEP = 10;

export type ClipsPlan = NonNullable<Doc<"runSteps">["plan"]>;

export function isEmptySetting(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

/** A caption job's look settings, kept for drawing its caption file (plain values only). */
export function lookOf(settings: unknown): Record<string, string | number | boolean> {
  if (typeof settings !== "object" || settings === null || Array.isArray(settings)) return {};
  return Object.fromEntries(
    Object.entries(settings).filter(
      (entry): entry is [string, string | number | boolean] =>
        ["string", "number", "boolean"].includes(typeof entry[1]) &&
        (typeof entry[1] !== "number" || Number.isFinite(entry[1])),
    ),
  );
}

/** Queues jobs for a step, all or nothing. Returns their ids, or the reason it failed. */
export async function enqueueAll(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  wanted: { stepId: string; input: unknown }[],
): Promise<{ ok: true; jobIds: Id<"jobs">[] } | { ok: false; message: string }> {
  const jobIds: Id<"jobs">[] = [];
  for (const { stepId, input } of wanted) {
    const queued = await enqueueJob(ctx, {
      organizationId: run.organizationId,
      stepId,
      input,
      createdBy: run.startedBy ?? "automation",
      runStepId: step._id,
    });
    if (!queued.ok) {
      // Take back the jobs already queued; none has been sent yet.
      for (const jobId of jobIds) await ctx.db.delete(jobId);
      return { ok: false, message: queued.message };
    }
    jobIds.push(queued.jobId);
  }
  return { ok: true, jobIds };
}
