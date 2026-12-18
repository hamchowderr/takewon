import {
  type AutomationNode,
  cleanupRequest,
  cleanupSettings,
  creatorFromKey,
  planCleanup,
  readFileDetails,
  readSyncCheck,
  type SyncResult,
  syncCheckRequest,
} from "@takewon/automation-core";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { heardFrom, wordsFor } from "./moments";
import { triggersOfKind } from "./triggers";
import { advance } from "./runner";
import { enqueueAll } from "./stepJobs";
import { failStep } from "./stepFail";

/**
 * The Clean Up Pauses And Retakes step in a run. It starts like Add Motion Graphics: each
 * video is transcribed with word timestamps, and here its pauses are heard by the toolkit's
 * silence detection too ("listen", lib/moments.ts); its words are read in ("place",
 * convex/library/motion.ts). Then this plans what to keep by plain rules (automation-core
 * cleanup.ts) and sends one cut per file it makes ("render"): one cleaned video, or a file
 * per hook take and the body. Once they are cut, each file's lip sync is checked against
 * the recording at every join ("sync", `startSyncChecks`). No AI.
 */
export async function finishCleanup(
  ctx: MutationCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  step: Doc<"runSteps">,
  byNode: Map<string, Doc<"runSteps">>,
  jobs: Doc<"jobs">[],
) {
  const settings = cleanupSettings(node.input);
  // A recording dropped in a creator's folder inside a watched folder is theirs.
  if (!settings.creator && run.triggerKind === "folder") {
    const automation = await ctx.db.get(run.automationId);
    const folders = automation ? triggersOfKind(automation, "folder") : [];
    const folder = folders.find((each) => each.id === run.triggerId) ?? folders[0];
    const found = folder
      ? creatorFromKey((run.trigger as { key?: unknown } | null)?.key, folder.trigger.prefix)
      : null;
    if (found) settings.creator = found;
  }
  const renders: { stepId: string; input: unknown }[] = [];
  const cleaned: NonNullable<Doc<"runSteps">["cleaned"]> = [];
  const syncChecks: NonNullable<Doc<"runSteps">["syncChecks"]> = [];
  const stop = async (message: string) => {
    await failStep(ctx, run, step, byNode, message);
    await advance(ctx, run._id);
  };
  for (const heard of heardFrom(jobs)) {
    const spoken = await wordsFor(ctx, run.organizationId, heard.url);
    const words = spoken?.words ?? [];
    const duration = heard.duration ?? spoken?.duration ?? 0;
    if (duration <= 0) return stop("Could not tell how long the video is.");
    if (words.length === 0) {
      return stop("No speech was heard in the video, so there was nothing to clean up.");
    }
    const plan = planCleanup({ words, pauses: heard.pauses ?? [], duration, settings });
    if (plan.parts.length === 0) {
      return stop("Nothing was left to keep once the pauses and retakes were taken out.");
    }
    const details = readFileDetails(heard.metadata);
    // With a creator named, the one cleaned video is their body take too.
    const labels = plan.parts.map((part) => part.label ?? (settings.creator ? "body" : null));
    for (const part of plan.parts) {
      renders.push({
        stepId: "ffmpeg-compose",
        input: cleanupRequest(heard.url, part, details?.fps, settings.jcut),
      });
      // The file's own address is only known once it is cut; the rest of its check is now.
      const check = syncCheckRequest("", heard.url, part, details?.fps, settings.jcut) as {
        segments: { start: number; end: number; output: number }[];
        rate: number;
        lead_frames?: number;
      };
      syncChecks.push({
        source: heard.url,
        segments: check.segments,
        rate: check.rate,
        ...(check.lead_frames ? { lead_frames: check.lead_frames } : {}),
      });
    }
    cleaned.push({
      source: heard.url,
      before: plan.before,
      after: plan.after,
      pauses: plan.pauses,
      pauseSeconds: plan.pauseSeconds,
      retakes: plan.retakes,
      retakeSeconds: plan.retakeSeconds,
      hooks: plan.hooks,
      labels,
      ...(settings.creator ? { creator: settings.creator } : {}),
      ...(settings.jcut > 0 ? { jcut: settings.jcut } : {}),
    });
  }
  if (renders.length === 0) return stop("No video reached this step.");
  const queued = await enqueueAll(ctx, run, step, renders);
  if (!queued.ok) return stop(queued.message);
  await ctx.db.patch(step._id, { stage: "render", jobIds: queued.jobIds, cleaned, syncChecks });
  await advance(ctx, run._id);
}

/**
 * The cleaned files are cut: send each one's lip-sync check (/v1/video/sync/check) against
 * the recording, keeping the files and their codes on the step meanwhile. Returns false
 * when there is nothing to check, and the step then finishes as usual.
 */
export async function startSyncChecks(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  renders: Doc<"jobs">[],
  done: Pick<Doc<"runSteps">, "outputs" | "labels">,
): Promise<boolean> {
  const plans = step.syncChecks ?? [];
  if (plans.length === 0 || plans.length !== renders.length) return false;
  const wanted = renders.flatMap((job, index) => {
    const file = job.outputs[0];
    return file
      ? [{ stepId: "video-sync-check", input: { video_url: file, ...plans[index] } }]
      : [];
  });
  if (wanted.length !== renders.length) return false;
  const queued = await enqueueAll(
    ctx,
    run,
    step,
    wanted.map(({ stepId, input }) => {
      const { source, ...rest } = input;
      return { stepId, input: { ...rest, source_url: source } };
    }),
  );
  if (!queued.ok) return false;
  await ctx.db.patch(step._id, {
    stage: "sync",
    // The cut files' jobs stay with the step, so its files are still found from them.
    jobIds: [...renders.map((job) => job._id), ...queued.jobIds],
    outputs: done.outputs,
    ...(done.labels && done.labels.length > 0 ? { labels: done.labels } : {}),
  });
  return true;
}

/**
 * The lip-sync checks are back: keep what each said with its file and finish the step. A
 * check that failed (a toolkit from before the check, say) leaves that file unchecked and
 * never fails the step, since the files themselves are made.
 */
export async function finishSyncChecks(
  ctx: MutationCtx,
  step: Doc<"runSteps">,
  jobs: Doc<"jobs">[],
): Promise<void> {
  const checks = jobs.filter((job) => job.stepId === "video-sync-check");
  const results: (SyncResult | null)[] = checks.map((job) =>
    job.status === "done" ? readSyncCheck(job.result) : null,
  );
  let at = 0;
  const cleaned = (step.cleaned ?? []).map((one) => {
    const sync = one.labels.map(() => results[at++] ?? null);
    return { ...one, sync };
  });
  await ctx.db.patch(step._id, {
    status: "done",
    cleaned,
    syncChecks: undefined,
    finishedAt: Date.now(),
    retryError: undefined,
  });
}
