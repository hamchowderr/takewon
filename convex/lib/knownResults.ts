import { sourceKey } from "@takewon/automation-core";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { sha256Hex } from "./fingerprint";

/**
 * A file is not transcribed twice. A Transcribe job on a file the team already transcribed
 * with the same settings takes the earlier job's result instead of going to the toolkit:
 * a second run of an automation on the same Library file, or Chapters and Carousel hearing
 * a video a Transcribe step already heard. A different language or other setting changes
 * what comes back, so it is part of the key and still transcribes.
 */

// Steps whose result depends only on the file and the settings.
const REUSABLE_STEPS = new Set(["media-transcribe"]);
// Settings that never change what comes back.
const IGNORED = new Set(["id", "webhook_url"]);
// The earlier jobs with the same key looked at, newest first.
const MOST_EARLIER = 10;

/** The same value with every object's keys in order, so equal settings write the same. */
function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, ordered((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

/**
 * The key a job's result is known by: the step, the file's address without its query (a
 * fresh signed link to the same file is the same file) and the other settings. Null for a
 * step whose result is not reused, or a job without a file.
 */
export async function reuseKeyOf(stepId: string, input: unknown): Promise<string | null> {
  if (!REUSABLE_STEPS.has(stepId) || !input || typeof input !== "object") return null;
  const settings = input as Record<string, unknown>;
  if (typeof settings.media_url !== "string" || !settings.media_url) return null;
  const kept = Object.fromEntries(
    Object.entries(settings).filter(([key, value]) => !IGNORED.has(key) && value !== undefined),
  );
  return await sha256Hex(
    JSON.stringify(ordered({ step: stepId, ...kept, media_url: sourceKey(settings.media_url) })),
  );
}

/**
 * The newest finished job with this key whose files are all still there (the daily
 * clean-up has not looked at them yet), or null.
 */
export async function earlierResult(
  ctx: QueryCtx,
  organizationId: string,
  key: string,
): Promise<Doc<"jobs"> | null> {
  const earlier = await ctx.db
    .query("jobs")
    .withIndex("by_organization_and_reuseKey", (q) =>
      q.eq("organizationId", organizationId).eq("reuseKey", key),
    )
    .order("desc")
    .take(MOST_EARLIER);
  return (
    earlier.find(
      (job) =>
        job.status === "done" && job.outputsClearedAt === undefined && job.result !== undefined,
    ) ?? null
  );
}

/**
 * What a new job starts with: its key and, when the file was worked on before with the
 * same settings, the earlier job, so the new one is saved as sent and never goes out.
 */
export async function reuseFor(
  ctx: QueryCtx,
  organizationId: string,
  stepId: string,
  input: unknown,
): Promise<{ fields: Partial<Doc<"jobs">>; earlier: Doc<"jobs"> | null }> {
  const reuseKey = await reuseKeyOf(stepId, input);
  const earlier = reuseKey ? await earlierResult(ctx, organizationId, reuseKey) : null;
  if (!reuseKey) return { fields: {}, earlier: null };
  if (!earlier) return { fields: { reuseKey }, earlier: null };
  const now = Date.now();
  return {
    fields: {
      reuseKey,
      reusedFrom: earlier._id,
      status: "running",
      dispatchedAt: now,
      startedAt: now,
    },
    earlier,
  };
}

/** Records the earlier job's result as the new job's, as the toolkit's answer would be. */
export async function finishFromEarlier(
  ctx: MutationCtx,
  jobId: Doc<"jobs">["_id"],
  earlier: Doc<"jobs"> | null,
): Promise<void> {
  if (!earlier) return;
  await ctx.scheduler.runAfter(0, internal.automations.jobs.finish, {
    jobId,
    ok: true,
    result: earlier.result,
  });
}
