import {
  type Brand,
  HEARING_STEPS,
  unusableShareLink,
  withDownloadLinks,
  withSpokenLanguage,
} from "@takewon/automation-core";
import {
  getStep,
  inputProblem,
  isTeamStepId,
  SAVED_LOOK_STEP,
  userInputSchema,
} from "@takewon/step-catalog";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { brandOfKit, resolveBrandKit } from "./brandKits";
import { captionSetupOf } from "./captions";
import { onOperatorToolkit } from "./edition";
import { lookSettingFor, teamLooksOf } from "./looks";
import { finishFromEarlier, reuseFor } from "./knownResults";
import { withKeptMask } from "./masks";
import { toolkitPool } from "./pools";
import { ownToolkitJobs, sharedToolkitJobs } from "./queues";
import { withTeamSteps } from "./teamSteps";

export const DEFAULT_PARALLEL_JOBS = 3;
export const MAX_PARALLEL_JOBS = 20;
// A job with no answer this long after it was sent is marked failed, so nothing waits forever.
const GIVE_UP_AFTER_MS = 6 * 60 * 60 * 1000;

function randomToken(): string {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
}

export async function parallelLimit(ctx: QueryCtx, organizationId: string): Promise<number> {
  const settings = await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
  return settings?.maxParallelJobs ?? DEFAULT_PARALLEL_JOBS;
}

export type MusicTrack = { name: string; file: string };

/**
 * The brand steps use, from the finished brand kit (convex/lib/brandKits.ts): the logo,
 * colour and font, card, intro and outro, and the music library. The first track is the
 * one a step uses when it does not pick another, so it is also `brand.music`. For an
 * automation that is for a client, the client's kit fills in on top of the team's, and its
 * music, when it has any, replaces the team's library.
 */
export async function brandAndMusicOf(
  ctx: QueryCtx,
  organizationId: string,
  clientId?: Id<"clients"> | null,
  asUserId?: string | null,
): Promise<{ brand: Brand; music: MusicTrack[] }> {
  const finished = await resolveBrandKit(ctx, { organizationId, clientId, asUserId });
  return { brand: brandOfKit(finished.kit), music: finished.music };
}

/**
 * The logo, colour, font and first music track steps use. Empty when none are set. For
 * "Brand: Me" work (`asUserId`, never with a client) that person's kit fills in first.
 */
export async function brandOf(
  ctx: QueryCtx,
  organizationId: string,
  clientId?: Id<"clients"> | null,
  asUserId?: string | null,
): Promise<Brand> {
  return (await brandAndMusicOf(ctx, organizationId, clientId, asUserId)).brand;
}

/** The brand a run's steps use: its client's, the person's it is for, or the team's. */
export async function brandOfRun(
  ctx: QueryCtx,
  run: Pick<Doc<"runs">, "organizationId" | "clientId" | "brandUserId">,
): Promise<Brand> {
  return await brandOf(ctx, run.organizationId, run.clientId, run.brandUserId);
}

type Enqueued =
  | { ok: true; jobId: Id<"jobs"> }
  | { ok: false; code: "not_found" | "invalid_input" | "no_toolkit"; message: string };

/**
 * Checks a step's input and adds the job to the team's queue. It is not sent to the
 * toolkit here: call pump() afterwards, which puts it in line to be sent.
 */
export async function enqueueJob(
  ctx: MutationCtx,
  args: {
    organizationId: string;
    stepId: string;
    input: unknown;
    createdBy: string;
    runStepId?: Id<"runSteps">;
  },
): Promise<Enqueued> {
  await withTeamSteps(ctx, args.organizationId);
  if (args.stepId === SAVED_LOOK_STEP) {
    // The saved look's name is swapped for the look itself, so a look changed in Settings
    // is the one used from the next job on, from a run, the Steps page or the agent.
    const input = (args.input ?? {}) as Record<string, unknown>;
    const looks = await teamLooksOf(ctx, args.organizationId);
    args = { ...args, input: { ...input, look: lookSettingFor(looks, input.look) } };
  }
  const found = getStep(args.stepId);
  if (!found) return { ok: false, code: "not_found", message: "Unknown step." };
  // A team step is sent as the FFmpeg compose request it fills in, so the job needs
  // nothing of the team step once queued, even if the step is changed or removed later.
  // A Drive or Dropbox share link opens a preview page, so the toolkit is handed the
  // address that downloads the file instead; a folder link cannot work at all.
  const unusable = unusableShareLink(args.input);
  if (unusable) return { ok: false, code: "invalid_input", message: unusable.problem };
  const step = isTeamStepId(found.id) ? null : found;
  if (!step) {
    const parsedBlanks = userInputSchema(found).safeParse(withDownloadLinks(args.input));
    if (!parsedBlanks.success) {
      return {
        ok: false,
        code: "invalid_input",
        message: inputProblem(
          found,
          parsedBlanks.error.issues,
          (args.input ?? {}) as Record<string, unknown>,
        ),
      };
    }
    return await enqueueJob(ctx, {
      ...args,
      stepId: "ffmpeg-compose",
      input: found.toRequest!(parsedBlanks.data, {}),
    });
  }

  const parsed = userInputSchema(step).safeParse(withDownloadLinks(args.input));
  if (!parsed.success) {
    return {
      ok: false,
      code: "invalid_input",
      message: inputProblem(
        step,
        parsed.error.issues,
        (args.input ?? {}) as Record<string, unknown>,
      ),
    };
  }

  const connections = await ctx.db
    .query("toolkitConnections")
    .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
    .take(50);
  const connection = connections.find((candidate) => candidate.status === "ok") ?? connections[0];
  if (!connection) return { ok: false, code: "no_toolkit", message: "Connect a toolkit first." };

  // The speaker's cut-out made before for this video, so it is not made again.
  const masked = await withKeptMask(
    ctx,
    args.organizationId,
    step.id,
    parsed.data as Record<string, unknown>,
  );
  // A step that hears the video is told the language spoken in the team's videos: left to
  // guess from the first 30 seconds, the speech model once heard an English talk with a
  // music intro as Welsh, and the transcript never finished (spoken-language.ts).
  const input = HEARING_STEPS.has(step.id)
    ? withSpokenLanguage(step.id, masked, (await captionSetupOf(ctx, args.organizationId)).language)
    : masked;
  // A file transcribed before with the same settings takes that result, not the toolkit's
  // time: the job starts as sent and its result is recorded at once (lib/knownResults.ts).
  const reuse = await reuseFor(ctx, args.organizationId, step.id, input);
  const jobId = await ctx.db.insert("jobs", {
    organizationId: args.organizationId,
    connectionId: connection._id,
    stepId: step.id,
    input,
    status: "queued",
    webhookToken: randomToken(),
    toolkitJobId: null,
    outputs: [],
    error: null,
    createdBy: args.createdBy,
    startedAt: null,
    finishedAt: null,
    runStepId: args.runStepId,
    ...reuse.fields,
  });
  await finishFromEarlier(ctx, jobId, reuse.earlier);
  return { ok: true, jobId };
}

// A worker count read from the toolkit longer ago than this is not trusted.
const WORKERS_FRESH_FOR_MS = 30 * 60 * 1000;

// Trouble within this long of the last cut is the same trouble, so it cuts the total once.
const CUT_AT_MOST_EVERY_MS = 30 * 1000;

// The most of a team's jobs put in line in one pump.
const JOBS_LOOKED_AT = 500;

/**
 * The full total: the number of workers the toolkit reports (checked every few minutes),
 * unless HOSTED_TOOLKIT_JOBS_AT_ONCE sets it. Null when there is no such total.
 */
async function fullSharedLimit(ctx: QueryCtx): Promise<number | null> {
  const raw = Number(process.env.HOSTED_TOOLKIT_JOBS_AT_ONCE?.trim() || NaN);
  if (Number.isInteger(raw) && raw > 0) return raw;
  const known = await ctx.db.query("sharedToolkitWorkers").first();
  if (!known || known.workers === null || known.workers <= 0) return null;
  if (Date.now() - known.checkedAt > WORKERS_FRESH_FOR_MS) return null;
  return known.workers;
}

/**
 * The most jobs all teams on the operator's toolkit may have there at once, or null when
 * there is no such total. It is the full total, or less while backing off after the
 * toolkit was busy or out of reach. Each team's own limit on jobs at once still applies
 * under it.
 */
export async function sharedLimit(ctx: QueryCtx): Promise<number | null> {
  const full = await fullSharedLimit(ctx);
  if (full === null) return null;
  const known = await ctx.db.query("sharedToolkitWorkers").first();
  return known?.allowed !== undefined ? Math.min(full, known.allowed) : full;
}

/** Gives the shared toolkit's queue the total as it stands; a higher one sends at once. */
async function syncSharedLimit(ctx: MutationCtx): Promise<void> {
  await sharedToolkitJobs.setGlobalLimit(ctx, await sharedLimit(ctx));
}

async function sharedState(ctx: MutationCtx): Promise<Doc<"sharedToolkitWorkers">> {
  const known = await ctx.db.query("sharedToolkitWorkers").first();
  if (known) return known;
  const id = await ctx.db.insert("sharedToolkitWorkers", { workers: null, checkedAt: 0 });
  return (await ctx.db.get(id))!;
}

/**
 * Keeps the operator toolkit's worker count, and sends waiting jobs at once when it has
 * grown. Null when the toolkit could not say.
 */
export async function recordSharedWorkers(ctx: MutationCtx, workers: number | null): Promise<void> {
  const known = await sharedState(ctx);
  await ctx.db.patch(known._id, { workers, checkedAt: Date.now() });
  await syncSharedLimit(ctx);
}

/**
 * The shared toolkit was busy, restarting or out of reach: halve the total for now (never
 * below one), so less is piled onto it while it struggles. The rest waits here, in turn.
 */
export async function sharedToolkitTrouble(ctx: MutationCtx): Promise<void> {
  const current = await sharedLimit(ctx);
  if (current === null) return;
  const known = await sharedState(ctx);
  const now = Date.now();
  if (known.cutAt !== undefined && now - known.cutAt < CUT_AT_MOST_EVERY_MS) return;
  await ctx.db.patch(known._id, { allowed: Math.max(1, Math.floor(current / 2)), cutAt: now });
  await syncSharedLimit(ctx);
}

/**
 * The shared toolkit took a job: while backing off, allow one more at once, until the
 * full total is back. Then sends the next waiting job, if any.
 */
export async function sharedToolkitWentFine(ctx: MutationCtx): Promise<void> {
  const known = await ctx.db.query("sharedToolkitWorkers").first();
  if (!known || known.allowed === undefined) return;
  const full = await fullSharedLimit(ctx);
  const allowed = known.allowed + 1;
  await ctx.db.patch(known._id, {
    allowed: full === null || allowed >= full ? undefined : allowed,
  });
  await syncSharedLimit(ctx);
}

/** Whether the team sends its jobs to the operator's toolkit, shared with other teams. */
async function onSharedToolkit(ctx: QueryCtx, organizationId: string): Promise<boolean> {
  const connection = await ctx.db
    .query("toolkitConnections")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
  return connection !== null && onOperatorToolkit(connection.baseUrl);
}

/** The queue a job waits in: the shared toolkit's, or the one for teams' own toolkits. */
function queueOf(shared: boolean | undefined) {
  return shared ? sharedToolkitJobs : ownToolkitJobs;
}

/** Hands a job over to be sent to the toolkit, with the give-up check that backs it. */
async function send(ctx: MutationCtx, job: Doc<"jobs">): Promise<void> {
  await ctx.db.patch(job._id, { dispatchedAt: Date.now() });
  // The toolkit pool calls jobs.sent when sending ends, even if the send crashed.
  await toolkitPool.enqueueAction(
    ctx,
    internal.automations.jobs.dispatch,
    { jobId: job._id },
    { onComplete: internal.automations.jobs.sent, context: { jobId: job._id } },
  );
  await ctx.scheduler.runAfter(GIVE_UP_AFTER_MS, internal.automations.jobs.giveUp, {
    jobId: job._id,
  });
}

/**
 * The queue's word that a job's turn has come (jobs.start): it is sent. A job that ended or
 * was removed while it waited gives its place up instead.
 */
export async function startJob(
  ctx: MutationCtx,
  itemId: string,
  jobId: Id<"jobs">,
  shared: boolean,
): Promise<void> {
  const job = await ctx.db.get(jobId);
  if (!job || job.status !== "queued" || job.dispatchedAt !== undefined) {
    await queueOf(shared).release(ctx, itemId);
    if (job) await ctx.db.patch(job._id, { queueItemId: undefined });
    return;
  }
  await send(ctx, job);
}

/** Gives up a removed job's place in its queue (lib/teamPurge.ts). */
export async function releaseJobPlace(ctx: MutationCtx, id: string): Promise<"done"> {
  const job = await ctx.db.get(id as Id<"jobs">);
  if (job?.queueItemId) await queueOf(job.sharedToolkit).release(ctx, job.queueItemId);
  return "done";
}

/**
 * Lets go of an ended job's place in its queue (done, failed, cancelled or given up), so
 * the next waiting job can be sent.
 */
export async function releaseEndedJob(ctx: MutationCtx, jobId: Id<"jobs">): Promise<void> {
  const job = await ctx.db.get(jobId);
  if (!job?.queueItemId || (job.status !== "done" && job.status !== "failed")) return;
  await queueOf(job.sharedToolkit).release(ctx, job.queueItemId);
  await ctx.db.patch(job._id, { queueItemId: undefined });
}

// Queue items looked at in one pass of the check below; a full page goes on in the next.
const PLACES_PER_PASS = 200;

/**
 * Frees every place in a toolkit queue whose job is done, failed or gone. A job's place is
 * freed when it ends (jobs.releasePlace), but if that is lost the place stays taken and the
 * team's other jobs wait for ever, so this runs every minute as the back-up. Returns where
 * the next page starts, or null when the whole queue was looked at.
 */
export async function freeEndedPlaces(
  ctx: MutationCtx,
  shared: boolean,
  after?: number,
): Promise<number | null> {
  const queue = queueOf(shared);
  const items = await queue.listItems(ctx, { after, limit: PLACES_PER_PASS });
  for (const item of items) {
    const jobId = (item.context as { jobId?: string } | null)?.jobId;
    const id = jobId ? ctx.db.normalizeId("jobs", jobId) : null;
    const job = id ? await ctx.db.get(id) : null;
    if (job && job.status !== "done" && job.status !== "failed") continue;
    await queue.release(ctx, item.itemId);
    if (job?.queueItemId === item.itemId) await ctx.db.patch(job._id, { queueItemId: undefined });
  }
  return items.length < PLACES_PER_PASS ? null : items[items.length - 1]!.createdAt;
}

/**
 * Puts the team's new jobs in line. The queue sends each job once the team is under its
 * limit on jobs at once and, on the operator's toolkit, once it is the team's turn among
 * every team using it, so one team's big batch cannot hold up everyone else's work.
 * Called whenever jobs are added, and when the team's limit changes.
 *
 * Only jobs not yet in line are read, so this does not clash with jobs in flight finishing
 * at the same moment.
 */
export async function pump(ctx: MutationCtx, organizationId: string): Promise<void> {
  const limit = await parallelLimit(ctx, organizationId);
  const shared = await onSharedToolkit(ctx, organizationId);
  if (shared) await syncSharedLimit(ctx);
  await queueOf(shared).setLimit(ctx, organizationId, limit);

  // Oldest first. A job sent before the queue held its place, and still at the toolkit,
  // is counted as running.
  for (const status of ["running", "queued"] as const) {
    const jobs = await ctx.db
      .query("jobs")
      .withIndex("by_organization_status_queueItemId", (q) =>
        q.eq("organizationId", organizationId).eq("status", status).eq("queueItemId", undefined),
      )
      .take(JOBS_LOOKED_AT);
    for (const job of jobs) {
      const running = status === "running" || job.dispatchedAt !== undefined;
      if (shared) await ctx.db.patch(job._id, { sharedToolkit: true });
      const itemId = await queueOf(shared).enqueue(
        ctx,
        internal.automations.jobs.start,
        { jobId: job._id, shared },
        { key: organizationId, limit, running },
      );
      // The job may already have ended in line (its turn came and it was gone).
      const now = await ctx.db.get(job._id);
      if (now && (now.status === "queued" || now.status === "running")) {
        await ctx.db.patch(job._id, { queueItemId: itemId });
      }
    }
  }
}

/**
 * Why a team's waiting jobs have not been sent yet, or null when they are about to be:
 * "own" when the team already has its own limit of jobs at once, "turn" when every team on
 * the shared toolkit is using its total and this team waits its turn, "held" when that total
 * is cut for now because the toolkit is struggling.
 */
export async function waitReason(
  ctx: QueryCtx,
  organizationId: string,
): Promise<{ reason: "own" | "turn" | "held"; limit: number } | null> {
  const limit = await parallelLimit(ctx, organizationId);
  const shared = await onSharedToolkit(ctx, organizationId);
  const line = await queueOf(shared).status(ctx, organizationId);
  if (line.running >= limit) return { reason: "own", limit };
  if (!shared || line.globalLimit === null || line.globalRunning < line.globalLimit) return null;
  const full = await fullSharedLimit(ctx);
  return { reason: full !== null && line.globalLimit < full ? "held" : "turn", limit };
}
