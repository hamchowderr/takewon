import type { ActionCtx, MutationCtx } from "../../_generated/server";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

import { bucketForFile, presign } from "../bucket";
import { sameSecret } from "../hmac";
import { HOOK_KEY_MS, hookTrigger, readHookCall } from "../hooks";
import { dueSchedules, scheduleTimesOf, triggersOfKind } from "../triggers";
import { startRun } from "../runStart";
import { READ_LINK_SECONDS } from "../automationRules";

/** A call with the same key a moment ago: the run it started. An older one is forgotten. */
async function repeatOf(
  ctx: MutationCtx,
  automationId: Id<"automations">,
  key: string,
  now: number,
): Promise<Id<"runs"> | null> {
  const earlier = await ctx.db
    .query("hookCalls")
    .withIndex("by_automation_and_key", (q) => q.eq("automationId", automationId).eq("key", key))
    .first();
  if (!earlier) return null;
  if (earlier.at > now - HOOK_KEY_MS) return earlier.runId;
  await ctx.db.delete(earlier._id);
  return null;
}

export async function startFromHookCall(
  ctx: MutationCtx,
  args: { automationId: string; token: string; body: unknown; key?: string },
) {
  const id = ctx.db.normalizeId("automations", args.automationId);
  const automation = id ? await ctx.db.get(id) : null;
  if (!automation) return { outcome: "not_found" as const };
  if (!sameSecret(args.token, automation.hookToken)) return { outcome: "forbidden" as const };
  const hook = triggersOfKind(automation, "webhook")[0];
  if (!automation.enabled || !hook) {
    return { outcome: "off" as const };
  }
  const now = Date.now();
  const repeat = args.key === undefined ? null : await repeatOf(ctx, automation._id, args.key, now);
  if (repeat) return { outcome: "repeat" as const, runId: repeat };
  const body = (args.body ?? {}) as Record<string, unknown>;
  const read = readHookCall(body);
  if (!read.ok) return { outcome: "invalid" as const, message: read.message };
  const started = await startRun(ctx, automation, "webhook", hookTrigger(read.call, body), null, {
    triggerId: hook.id,
    ...(read.call.callbackUrl ? { callbackUrl: read.call.callbackUrl } : {}),
  });
  if (!started.ok) return { outcome: "invalid" as const, message: started.message };
  if (args.key !== undefined) {
    await ctx.db.insert("hookCalls", {
      automationId: automation._id,
      key: args.key,
      runId: started.runId,
      at: now,
    });
  }
  return { outcome: "started" as const, runId: started.runId };
}

export async function startDueSchedules(ctx: MutationCtx) {
  const now = Date.now();
  const due = await ctx.db
    .query("automations")
    .withIndex("by_enabled_and_nextRunAt", (q) =>
      q.eq("enabled", true).gt("nextRunAt", 0).lte("nextRunAt", now),
    )
    .take(50);
  for (const automation of due) {
    const fired = dueSchedules(automation, now);
    // Each schedule that came due moves on to its next time; the others keep theirs.
    await ctx.db.patch(
      automation._id,
      scheduleTimesOf(
        automation,
        automation,
        true,
        now,
        fired.map((each) => each.id),
      ),
    );
    if (fired.length === 0) continue;
    // If the last run is still going, skip this turn so runs never pile up.
    const lastRun = await ctx.db
      .query("runs")
      .withIndex("by_automation", (q) => q.eq("automationId", automation._id))
      .order("desc")
      .first();
    if (lastRun && (lastRun.status === "running" || lastRun.status === "waiting")) continue;
    for (const { id, at } of fired) {
      await startRun(ctx, automation, "schedule", { scheduled_for: at }, null, {
        triggerId: id,
      });
    }
  }
}

export async function startFromFinishedUpload(ctx: ActionCtx, args: { uploadId: Id<"uploads"> }) {
  const found = await ctx.runQuery(internal.automations.automations.loadUploadForTrigger, args);
  if (!found) return;
  const { upload, storage } = found;
  const fileUrl = await presign(
    await bucketForFile(storage, upload),
    "GET",
    upload.key,
    READ_LINK_SECONDS,
  );
  const trigger = {
    file_url: fileUrl,
    file_name: upload.fileName,
    content_type: upload.contentType,
    size: upload.size,
    // What the toolkit read from the file: duration, width, height and so on.
    details: upload.details ?? null,
    // So what the run makes joins the content library as made from this upload.
    upload_id: upload._id,
  };
  // Each automation starts in its own small mutation, scheduled rather than called. One
  // mutation starting them all read so much (the file's known words among it) that the
  // words of the file, saved by its transcript at the same moment, kept conflicting with it until
  // Convex gave up, and none of them started. A scheduled mutation runs exactly once.
  for (const start of found.starts) {
    await ctx.scheduler.runAfter(0, internal.automations.automations.startFromUpload, {
      starts: [start],
      trigger,
    });
  }
}
