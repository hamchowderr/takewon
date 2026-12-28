import { sameSecret } from "../lib/hmac";
import { onCarouselJob } from "../lib/carousel";
import { onStoryboardVideoJob } from "../lib/storyboardVideos";
import { onTipPreviewJob } from "../team/trialTips";
import {
  failsTheSameEveryTime,
  getNodeType,
  withBrand,
  wrongKindOfFile,
} from "@takewon/automation-core";
import { cancelJob, getStep, jobStatus } from "@takewon/step-catalog";
import { vOnCompleteArgs } from "@convex-dev/workpool";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  mutation,
  query,
} from "../_generated/server";
import { requireMember } from "../lib/teamAuthz";
import { teamSpelling } from "../lib/brandKits";
import { decryptSecret } from "../lib/crypto";
import { keepMaskFrom } from "../lib/masks";
import { collectUrls } from "../lib/outputs";
import {
  brandOf,
  enqueueJob,
  freeEndedPlaces,
  pump,
  releaseEndedJob,
  startJob,
  waitReason,
} from "../lib/queue";
import { toolkitPool } from "../lib/pools";
import { vStartArgs } from "convex-fair-queue";

import { onLinkJobFinished } from "../library/links";
import { onLookJobFinished } from "../style/looks";
import { onStylePreviewJob } from "../style/stylePreviews";
import { wordsForJob } from "../lib/disclosure";
import { keepEnds, toolkitMessageText } from "../lib/toolkitMessage";
import { onJobFinished } from "../lib/runFinish";
import { onImportJobFinished } from "../lib/importJobs";
import { linkJobOf, toPublic, madeForOf, namesOfJob } from "../lib/jobs/views";
import { stopSlowTranscript } from "../lib/jobs/send";
import { dispatchJob } from "../lib/jobs/dispatch";

// A Convex document holds at most 1 MB, so a larger result is kept as its links only.
const MAX_RESULT_CHARS = 700_000;

/**
 * Runs one catalog step on the team's toolkit. The input is checked against the step's
 * schema before anything is sent. Returns the job id; the job then updates live.
 */
export const run = mutation({
  args: { organizationId: v.string(), stepId: v.string(), input: v.any() },
  returns: v.id("jobs"),
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    // Settings the team's brand fills in (music, logo...) are left empty to use it, as
    // in an automation.
    const nodeType = getNodeType(`step:${args.stepId}`);
    const input =
      nodeType?.brand && args.input && typeof args.input === "object"
        ? withBrand(nodeType, args.input, await brandOf(ctx, args.organizationId))
        : args.input;
    const queued = await enqueueJob(ctx, {
      organizationId: args.organizationId,
      stepId: args.stepId,
      input,
      createdBy: userId,
    });
    if (!queued.ok) throw new ConvexError({ code: queued.code, message: queued.message });
    await pump(ctx, args.organizationId);
    return queued.jobId;
  },
});

/**
 * A team's most recent jobs, newest first. `show: "hand"` keeps only the steps someone ran
 * by hand on the Steps page; a step an automation ran is on that run's page, and the Jobs
 * page links there. Left out, every job shows.
 */
export const list = query({
  args: {
    organizationId: v.string(),
    show: v.optional(v.union(v.literal("hand"), v.literal("all"))),
  },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const recent = await ctx.db
      .query("jobs")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(args.show === "hand" ? 300 : 100);
    // Meeting recordings being brought in show in Settings and Uploads, not with step jobs.
    // A video brought in from a pasted link shows here, named by its site.
    const jobs = recent
      .filter(
        (job) =>
          !job.zoomImportId &&
          !job.googleMeetImportId &&
          !job.microsoftImportId &&
          !job.dropboxImportId &&
          !job.googleDriveImportId &&
          !job.oneDriveImportId &&
          (args.show !== "hand" || madeForOf(job) === null),
      )
      .slice(0, 100);
    const wait = jobs.some((job) => job.status === "queued" && job.dispatchedAt === undefined)
      ? await waitReason(ctx, args.organizationId)
      : null;
    // The run each automation's step belongs to, read once per run.
    const runs = new Map<string, { runId: Id<"runs">; automationId: Id<"automations"> } | null>();
    const names = new Map<string, string | null>();
    const out = [];
    for (const job of jobs) {
      const madeFor = madeForOf(job);
      let run: {
        runId: Id<"runs">;
        automationId: Id<"automations">;
        automationName: string | null;
      } | null = null;
      if (job.runStepId) {
        let found = runs.get(job.runStepId);
        if (found === undefined) {
          const step = await ctx.db.get(job.runStepId);
          const row = step ? await ctx.db.get(step.runId) : null;
          found = row ? { runId: row._id, automationId: row.automationId } : null;
          runs.set(job.runStepId, found);
        }
        if (found) {
          let name = names.get(found.automationId);
          if (name === undefined) {
            name = (await ctx.db.get(found.automationId))?.name ?? null;
            names.set(found.automationId, name);
          }
          run = { ...found, automationName: name };
        }
      }
      out.push({ ...toPublic(job, wait, await linkJobOf(ctx, job)), madeFor, run });
    }
    return out;
  },
});

export const get = query({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job) return null;
    await requireMember(ctx, job.organizationId);
    const waiting = job.status === "queued" && job.dispatchedAt === undefined;
    return toPublic(
      job,
      waiting ? await waitReason(ctx, job.organizationId) : null,
      await linkJobOf(ctx, job),
    );
  },
});

/** Finished jobs that produced files, newest first: the outputs library. */

export const outputs = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const done = await ctx.db
      .query("jobs")
      .withIndex("by_organization_and_status", (q) =>
        q.eq("organizationId", args.organizationId).eq("status", "done"),
      )
      .order("desc")
      .take(100);
    return await Promise.all(
      done
        .filter(
          (job) =>
            job.outputs.length > 0 &&
            !job.libraryItemId &&
            !job.zoomImportId &&
            !job.googleMeetImportId &&
            !job.microsoftImportId &&
            !job.dropboxImportId &&
            !job.googleDriveImportId &&
            !job.oneDriveImportId &&
            !job.linkImportId,
        )
        .map(async (job) => {
          // Readable names, by link, and the step's own name: from the run the job was
          // part of, if it was.
          const { names, stepName } = await namesOfJob(ctx, job);
          return {
            jobId: job._id,
            stepId: job.stepId,
            stepName,
            finishedAt: job.finishedAt,
            urls: job.outputs,
            names,
          };
        }),
    );
  },
});

// Internal: the path from "queued" to a final state.

export const loadForDispatch = internalQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job || job.status !== "queued") return null;
    const connection = await ctx.db.get(job.connectionId);
    if (!connection) return null;
    // A step keeping a paid creator's disclosure gets the words heard in its videos.
    const step = getStep(job.stepId);
    const words = step?.readsWords
      ? await wordsForJob(ctx, job.organizationId, step, job.input)
      : undefined;
    return { job, connection, words, spelling: await teamSpelling(ctx, job.organizationId) };
  },
});

/** Sends the job to the toolkit and asks it to post the result back to our webhook. */
export const dispatch = internalAction({
  args: { jobId: v.id("jobs") },
  handler: (ctx, args) => dispatchJob(ctx, args),
});

export const markRunning = internalMutation({
  args: { jobId: v.id("jobs"), toolkitJobId: v.union(v.null(), v.string()) },
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (job?.stopOnToolkit && args.toolkitJobId && !job.toolkitJobId) {
      // Its run was stopped while it was being handed over: now it can be cancelled.
      await ctx.db.patch(args.jobId, { toolkitJobId: args.toolkitJobId });
      await toolkitPool.enqueueAction(
        ctx,
        internal.automations.jobs.cancelOnToolkit,
        { jobId: args.jobId },
        { retry: true },
      );
      return;
    }
    // The webhook can arrive before the toolkit's 202 does. Never move a finished job back.
    if (!job || job.status !== "queued") return;
    await ctx.db.patch(args.jobId, {
      status: "running",
      toolkitJobId: args.toolkitJobId,
      startedAt: Date.now(),
    });
  },
});

type Ending = { ok: boolean; result?: unknown; error?: string; permanent?: boolean };

/** What a job's document says once it ends: its status, result, files and error. */
async function finishedFields(ctx: MutationCtx, job: Doc<"jobs">, args: Ending) {
  const now = Date.now();
  const ended = { startedAt: job.startedAt ?? now, finishedAt: now };
  if (!args.ok) {
    // A picture given to Caption video and the like: the file can never work, so it is
    // said plainly (the toolkit's own words kept below, for "Show details") and not retried.
    const wrongFile = wrongKindOfFile(job.stepId, args.error);
    const error = wrongFile ? `${wrongFile}\n\n${args.error}` : args.error;
    // A request the toolkit turned down for what it asks, such as motion with nothing to
    // draw, fails the same way when sent again.
    const permanent = args.permanent || failsTheSameEveryTime(job.stepId, args.error);
    return {
      status: "failed" as const,
      result: undefined,
      outputs: [],
      error: error ?? "The step failed.",
      ...ended,
      ...(permanent ? { permanent: true } : {}),
    };
  }
  // A Convex document holds at most 1 MB. A very long transcript is kept as its file
  // links only; the full data is still at the toolkit's own output URLs.
  // A new speaker cut-out is kept for its video and is not one of the job's files.
  const result = await keepMaskFrom(ctx, job.organizationId, job.input, args.result);
  const tooLarge = JSON.stringify(result ?? null).length > MAX_RESULT_CHARS;
  return {
    status: "done" as const,
    result: tooLarge
      ? { note: "This result is too large to show here.", urls: collectUrls(result) }
      : result,
    outputs: collectUrls(result),
    error: null,
    ...ended,
  };
}

/** Lets everything waiting on a job know it ended, then sends on the team's next jobs. */
async function afterJobFinished(ctx: MutationCtx, job: Doc<"jobs">, args: Ending) {
  if (job.runStepId) await onJobFinished(ctx, job.runStepId);
  const failed = args.ok ? null : (args.error ?? "The step failed.");
  // A recording or drive file on its way in: it becomes an upload, or says why not.
  await onImportJobFinished(ctx, job, args.ok, failed);
  // A video on its way in from a pasted link.
  await onLinkJobFinished(ctx, job, args.ok ? args.result : null, failed);
  // A sample being studied for its look.
  await onLookJobFinished(ctx, job);
  // A preview of an effect: its cut sends the draw, and the draw ends it.
  await onStylePreviewJob(ctx, (await ctx.db.get(job._id))!);
  // A take of a storyboard's video, or the join of its takes.
  await onStoryboardVideoJob(ctx, (await ctx.db.get(job._id))!);
  // A carousel drawn outside a run: its slides join the library.
  await onCarouselJob(ctx, (await ctx.db.get(job._id))!);
  // A moving preview of a clip for the "clips ready" trial tip.
  await onTipPreviewJob(ctx, (await ctx.db.get(job._id))!);
  // A library file being made searchable: keep what was said in it.
  if (job.libraryItemId) {
    await ctx.scheduler.runAfter(0, internal.library.library.readTranscript, { jobId: job._id });
  }
  // The next waiting jobs are sent on separately. Reading the team's whole queue here
  // made this mutation clash with every job being added or finished at the same moment
  // (several recordings coming in, each then sent to be transcribed), and a result lost
  // that way left an upload "on its way" until the late check.
  await sendOnAfter(ctx, job);
}

/**
 * Frees an ended job's place and puts the team's new jobs in line, as two mutations: the
 * pump is the larger one and the likelier to clash, and a failed pump must not take the
 * freed place back with it (freeEndedPlaces catches any place still left).
 */
async function sendOnAfter(ctx: MutationCtx, job: Doc<"jobs">) {
  await ctx.scheduler.runAfter(0, internal.automations.jobs.releasePlace, { jobId: job._id });
  await ctx.scheduler.runAfter(0, internal.automations.jobs.pumpTeam, {
    organizationId: job.organizationId,
  });
}

export const finish = internalMutation({
  args: {
    jobId: v.id("jobs"),
    ok: v.boolean(),
    result: v.optional(v.any()),
    error: v.optional(v.string()),
    // Present when the call comes from the webhook, which must prove it knows the token.
    token: v.optional(v.string()),
    // True when trying the same job again could not end differently.
    permanent: v.optional(v.boolean()),
  },
  returns: v.union(v.literal("recorded"), v.literal("ignored"), v.literal("forbidden")),
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job) return "ignored";
    if (args.token !== undefined && !sameSecret(args.token, job.webhookToken)) {
      return "forbidden";
    }
    if (job.status === "done" || job.status === "failed") return "ignored";
    await ctx.db.patch(args.jobId, await finishedFields(ctx, job, args));
    await afterJobFinished(ctx, job, args);
    return "recorded";
  },
});

// A job that has waited this long without being sent is stopped, so old work cannot block
// the line after an outage. A step that tries again joins the back of the line.
const WAIT_AT_MOST_MS = 6 * 60 * 60 * 1000;

/** Stops jobs that waited too long to be sent. Runs every few minutes. */
export const ageOut = internalMutation({
  args: {},
  handler: async (ctx) => {
    const oldest = await ctx.db
      .query("jobs")
      .withIndex("by_status_and_dispatchedAt", (q) =>
        q.eq("status", "queued").eq("dispatchedAt", undefined),
      )
      .take(50);
    const cutoff = Date.now() - WAIT_AT_MOST_MS;
    for (const job of oldest) {
      if (job._creationTime > cutoff) break;
      await ctx.scheduler.runAfter(0, internal.automations.jobs.finish, {
        jobId: job._id,
        ok: false,
        error:
          "This job waited more than 6 hours without starting, so it was stopped to keep newer work moving. If the step tries again, it goes to the back of the line.",
      });
    }
  },
});

/** The toolkit queue's word that a job's turn has come: it is sent (lib/queue.ts). */
export const start = internalMutation({
  args: vStartArgs(v.object({ jobId: v.id("jobs"), shared: v.boolean() })),
  handler: async (ctx, { itemId, context }) => {
    await startJob(ctx, itemId, context.jobId, context.shared);
  },
});

/** Puts the team's new jobs in line for its toolkit. */
export const pumpTeam = internalMutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await pump(ctx, args.organizationId);
  },
});

/** Frees an ended job's place in its toolkit queue, which sends the next waiting job. */
export const releasePlace = internalMutation({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    await releaseEndedJob(ctx, args.jobId);
  },
});

/**
 * Every minute: frees places in the toolkit queues still held by jobs that ended or are
 * gone, a page at a time, in case a job's own release was lost.
 */
export const freePlaces = internalMutation({
  args: { shared: v.optional(v.boolean()), after: v.optional(v.number()) },
  handler: async (ctx, args) => {
    for (const shared of args.shared === undefined ? [true, false] : [args.shared]) {
      const next = await freeEndedPlaces(
        ctx,
        shared,
        args.shared === shared ? args.after : undefined,
      );
      if (next !== null) {
        await ctx.scheduler.runAfter(0, internal.automations.jobs.freePlaces, {
          shared,
          after: next,
        });
      }
    }
  },
});

export const giveUp = internalMutation({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job || job.status === "done" || job.status === "failed") return;
    await ctx.db.patch(args.jobId, {
      status: "failed",
      error: "The toolkit never reported a result for this job.",
      finishedAt: Date.now(),
    });
    if (job.runStepId) await onJobFinished(ctx, job.runStepId);
    await onImportJobFinished(ctx, job, false, "The toolkit never reported a result for this job.");
    await onLinkJobFinished(ctx, job, null, "The toolkit never reported a result for this job.");
    await onLookJobFinished(ctx, job);
    await onStylePreviewJob(ctx, (await ctx.db.get(job._id))!);
    await onStoryboardVideoJob(ctx, (await ctx.db.get(job._id))!);
    if (job.libraryItemId) {
      await ctx.scheduler.runAfter(0, internal.library.library.readTranscript, { jobId: job._id });
    }
    await sendOnAfter(ctx, job);
  },
});

// Late results. The toolkit posts each result to our webhook, but a post can be lost: the
// toolkit restarts in the middle of a job, or this backend cannot be reached at that
// moment. Rather than leave the run "Running" until the job gives up hours later, the
// dashboard asks the toolkit about any job whose result is late.

/** A job running this long without a result is asked about. */
export const ASK_AFTER_MS = 2 * 60 * 1000;
/** Then it is asked about again this often. */
export const ASK_EVERY_MS = 2 * 60 * 1000;
/** A job the toolkit has no record of, this long after it started, is lost. */
export const LOST_AFTER_MS = 5 * 60 * 1000;

export const LOST_JOB_ERROR =
  "The toolkit lost this job before it finished, most likely because it restarted.";

export const NOT_SENT_ERROR = "The job could not be sent to the toolkit.";

/**
 * Called by the toolkit pool when sending a job ended. A send that crashed or ran out of
 * time leaves the job waiting, holding one of the team's places: it is failed, not
 * permanently, so its step can send it again.
 */
export const sent = internalMutation({
  args: vOnCompleteArgs(v.object({ jobId: v.id("jobs") })),
  handler: async (ctx, { context, result }) => {
    if (result.kind === "success") return;
    const job = await ctx.db.get(context.jobId);
    if (!job || job.status !== "queued") return;
    await ctx.scheduler.runAfter(0, internal.automations.jobs.finish, {
      jobId: job._id,
      ok: false,
      error: NOT_SENT_ERROR,
    });
  },
});

/** Every minute: books a question to the toolkit for each running job that is late. */
export const checkLate = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const running = await ctx.db
      .query("jobs")
      .withIndex("by_status", (q) => q.eq("status", "running"))
      .take(500);
    for (const job of running) {
      if (await stopSlowTranscript(ctx, job, now)) continue;
      if (!job.toolkitJobId) continue;
      if ((job.startedAt ?? now) > now - ASK_AFTER_MS) continue;
      if ((job.lastAskedAt ?? 0) > now - ASK_EVERY_MS) continue;
      await ctx.db.patch(job._id, { lastAskedAt: now });
      await toolkitPool.enqueueAction(ctx, internal.automations.jobs.askToolkit, {
        jobId: job._id,
      });
    }
  },
});

export const loadForAsking = internalQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job || job.status !== "running" || !job.toolkitJobId) return null;
    const connection = await ctx.db.get(job.connectionId);
    if (!connection) return null;
    return { job, connection };
  },
});

/** Asks the toolkit about one late job and records what it says. */
export const askToolkit = internalAction({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    const loaded = await ctx.runQuery(internal.automations.jobs.loadForAsking, {
      jobId: args.jobId,
    });
    if (!loaded) return;
    const { job, connection } = loaded;
    let answer;
    try {
      answer = await jobStatus(
        { baseUrl: connection.baseUrl, apiKey: await decryptSecret(connection.apiKeyCipher) },
        job.toolkitJobId!,
        { signal: AbortSignal.timeout(30_000) },
      );
    } catch {
      // The toolkit is busy or out of reach: ask again on the next round.
      return;
    }
    if (answer.state === "finished") {
      const ok = answer.envelope.code === 200;
      await ctx.runMutation(internal.automations.jobs.finish, {
        jobId: job._id,
        ok,
        result: ok ? answer.envelope.response : undefined,
        error: ok ? undefined : keepEnds(toolkitMessageText(answer.envelope.message)),
      });
    } else if (
      answer.state === "unknown" &&
      (job.startedAt ?? Date.now()) <= Date.now() - LOST_AFTER_MS
    ) {
      // Not permanent: the same job sent again may well work.
      await ctx.runMutation(internal.automations.jobs.finish, {
        jobId: job._id,
        ok: false,
        error: LOST_JOB_ERROR,
      });
    }
  },
});

export const loadForCancelling = internalQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job?.stopOnToolkit || !job.toolkitJobId) return null;
    const connection = await ctx.db.get(job.connectionId);
    if (!connection) return null;
    return { toolkitJobId: job.toolkitJobId, connection };
  },
});

/**
 * Asks the toolkit to cancel a job whose run was stopped, so its worker takes other work
 * instead of finishing a result nobody uses. A busy or unreachable toolkit is asked again
 * (the pool retries it with backoff); cancelling twice changes nothing.
 */
export const cancelOnToolkit = internalAction({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    const loaded = await ctx.runQuery(internal.automations.jobs.loadForCancelling, {
      jobId: args.jobId,
    });
    if (!loaded) return;
    const { toolkitJobId, connection } = loaded;
    await cancelJob(
      { baseUrl: connection.baseUrl, apiKey: await decryptSecret(connection.apiKeyCipher) },
      toolkitJobId,
      { signal: AbortSignal.timeout(30_000) },
    );
  },
});
