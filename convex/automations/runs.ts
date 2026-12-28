import { triggersOf } from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, mutation, type MutationCtx, query } from "../_generated/server";
import { runEnded } from "../lib/chain";
import { approvalView } from "../lib/approvals.paid";
import { agentToolAskOf } from "../lib/agentStep";
import { membersOf } from "../lib/members";
import { isMember, requireMember } from "../lib/teamAuthz";
import { loggedJob } from "../lib/stepLog";
import { finishWait } from "../lib/runFinish";
import { reachedBefore } from "../lib/testFrom";
import { pickUp as pickUpRun, pickUpCheck, stepsOf } from "../lib/pickUp";
import { pump, releaseEndedJob } from "../lib/queue";
import { stopOnToolkit } from "../lib/jobs/stop";
import {
  EDITORS,
  editorFiles as filesForEditors,
  fileNameOf,
  sourcesOf,
} from "@takewon/timeline-export";
import { captionsOf, cutListOf, editorsOf, finishedFiles } from "../lib/exports";
import { outputNamesOf, startingFileName } from "../lib/outputs";
import { advance, retryAgentStepNow, retryStepNow } from "../lib/runner";
import { approvalTimeUp as decideWhenTimeIsUp, decideApproval } from "../lib/runFinish";
import { startRun } from "../lib/runStart";
import { keepFixedWords } from "../lib/wordFixes";
import { runView } from "../lib/runs/view";
import { testName, summary } from "../lib/runs/summary";

export { startingFileName };

/** An automation's most recent runs, newest first. */
export const listForAutomation = query({
  args: { automationId: v.id("automations") },
  handler: async (ctx, args) => {
    const automation = await ctx.db.get(args.automationId);
    if (!automation) return [];
    await requireMember(ctx, automation.organizationId);
    const runs = await ctx.db
      .query("runs")
      .withIndex("by_automation", (q) => q.eq("automationId", args.automationId))
      .order("desc")
      .take(50);
    return runs.map(summary);
  },
});

/**
 * The automation's recent runs that finished every step before `nodeId`, newest first,
 * to test that step with what they made. A test counts, so a step can be tried with the
 * answer an earlier step gave in its own test.
 */
export const reachedStep = query({
  args: { automationId: v.id("automations"), nodeId: v.string() },
  handler: async (ctx, args) => {
    const automation = await ctx.db.get(args.automationId);
    if (!automation) return [];
    if (!(await isMember(ctx, automation.organizationId))) return [];
    const runs = await ctx.db
      .query("runs")
      .withIndex("by_automation", (q) => q.eq("automationId", args.automationId))
      .order("desc")
      .take(30);
    const found = [];
    for (const run of runs) {
      const steps = await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", run._id))
        .take(200);
      if (!reachedBefore(automation, args.nodeId, steps).ok) continue;
      found.push({
        runId: run._id,
        startedAt: run._creationTime,
        startedWith: startingFileName(run.trigger),
        // For a test of one step: that step's name, as it was when tested.
        testOf: run.test ? testName(run) : null,
      });
      if (found.length === 10) break;
    }
    return found;
  },
});

/**
 * The automation's newest run, with just enough of each step to light up the editor's
 * canvas while it goes. Null when it has never run.
 */
export const latestForAutomation = query({
  args: { automationId: v.id("automations") },
  handler: async (ctx, args) => {
    const automation = await ctx.db.get(args.automationId);
    if (!automation) return null;
    if (!(await isMember(ctx, automation.organizationId))) return null;
    const run = await ctx.db
      .query("runs")
      .withIndex("by_automation", (q) => q.eq("automationId", args.automationId))
      .order("desc")
      .first();
    if (!run) return null;
    const steps = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .take(200);
    return {
      ...summary(run),
      steps: steps.map((step) => ({
        nodeId: step.nodeId,
        status: step.status,
        jobCount: step.jobIds.length,
        branches: step.branches,
        stage: step.stage,
        resumeAt: step.resumeAt,
        retryAt: step.retryAt ?? null,
      })),
    };
  },
});

/** One run with the live state of every step. */
export const get = query({
  args: { runId: v.id("runs") },
  handler: (ctx, args) => runView(ctx, args, approvalView),
});

/** The most jobs a step's log lists. */
const LOG_JOBS = 100;

/**
 * One step's log: every job it sent, earlier tries too, oldest first, and each try that
 * failed and was tried again. Null for someone outside the team.
 */
export const stepLog = query({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const step = await ctx.db.get(args.runStepId);
    if (!step) return null;
    const run = await ctx.db.get(step.runId);
    if (!run || !(await isMember(ctx, run.organizationId))) return null;
    const jobs = await ctx.db
      .query("jobs")
      .withIndex("by_runStep", (q) => q.eq("runStepId", step._id))
      .take(LOG_JOBS + 1);
    return {
      tries: step.tries ?? [],
      jobs: jobs.slice(0, LOG_JOBS).map(loggedJob),
      more: jobs.length > LOG_JOBS,
      // The files it handed on, each with the file it was made from and the one the run
      // started with. Steps that finished before these were kept have none.
      files: (step.items ?? []).slice(0, LOG_JOBS),
    };
  },
});

/**
 * The files that open a run's cuts in the team's video editors, made on the spot from
 * the cuts the run saved. Null when the run has no cuts to open.
 */
export const editorFiles = query({
  args: { runId: v.id("runs") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run || !(await isMember(ctx, run.organizationId))) return null;
    const steps = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .take(200);
    const cuts = await cutListOf(ctx, run, steps);
    if (!cuts) return null;
    const editors = await editorsOf(ctx, run.organizationId);
    return {
      timelines: cuts.timelines.length,
      editors: EDITORS.filter((editor) => editors.includes(editor.id)).map((editor) => editor.name),
      usesCapCut: editors.includes("capcut"),
      files: filesForEditors(cuts, editors, await captionsOf(ctx, run, steps)),
      // The finished clips, for editors that open no timeline and for anyone who wants
      // everything in one folder.
      clips: finishedFiles(run, steps),
      // Readable names for the clips, by link, to save them under.
      clipNames: outputNamesOf(run, steps),
      // The folder the desktop app saves everything into: the automation and the day it ran.
      folder: `${run.automationName} ${new Date(run._creationTime).toISOString().slice(0, 10)}`,
      // The recordings the timelines point at, under the file names the timelines use, so
      // the desktop app can save them next to the timelines.
      recordings: sourcesOf(cuts).map((source) => ({
        url: source.url,
        name: fileNameOf(source.url),
      })),
    };
  },
});

/** Steps across the team that are waiting for someone to approve them. */
export const waitingApprovals = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const members = await membersOf(ctx, args.organizationId);
    const steps = await ctx.db
      .query("runSteps")
      .withIndex("by_organization_and_status", (q) =>
        q.eq("organizationId", args.organizationId).eq("status", "waiting_approval"),
      )
      .take(50);
    const found = [];
    for (const step of steps) {
      const run = await ctx.db.get(step.runId);
      if (!run || (run.status !== "running" && run.status !== "waiting")) continue;
      found.push({
        runStepId: step._id,
        runId: run._id,
        automationId: run.automationId,
        automationName: run.automationName,
        waitingSince: step.startedAt,
        ...approvalView(step, run, members, userId),
        toolAsk: agentToolAskOf(step, run),
      });
    }
    return found;
  },
});

/**
 * Approves or rejects an approval step. The reviewers it names may decide, and so may the
 * team's owners and admins; with no reviewers named, anyone on the team.
 */
export const decide = mutation({
  args: {
    runStepId: v.id("runSteps"),
    approved: v.boolean(),
    // For an Agent step's tool that asks first: settings the person changed before saying
    // yes, and why they said no.
    edits: v.optional(v.record(v.string(), v.any())),
    reason: v.optional(v.string()),
    // For an approval set to let the reviewer fix the words: the words they fixed.
    wordFixes: v.optional(
      v.array(v.object({ file: v.number(), word: v.number(), text: v.string() })),
    ),
  },
  handler: async (ctx, args) => {
    const step = await ctx.db.get(args.runStepId);
    if (!step) throw new ConvexError({ code: "not_found", message: "This step no longer exists." });
    const { userId } = await requireMember(ctx, step.organizationId);
    if (step.status !== "waiting_approval") {
      throw new ConvexError({ code: "conflict", message: "Someone has already decided this." });
    }
    const run = await ctx.db.get(step.runId);
    if (args.approved && args.wordFixes && run && !step.agentPause) {
      await keepFixedWords(ctx, run, step, args.wordFixes);
    }
    await decideApproval(ctx, step, args.approved, userId, args.reason, args.edits);
  },
});

/**
 * Stops a run. Steps that have not started are skipped and jobs still waiting for a
 * slot are dropped. A job already on the toolkit is cancelled there too, so it stops
 * holding one of the toolkit's workers.
 */
export const cancel = mutation({
  args: { runId: v.id("runs") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) return;
    await requireMember(ctx, run.organizationId);
    await cancelRun(ctx, run);
  },
});

/**
 * Stops a run, and every run one of its "Run an automation" steps is waiting on. A step
 * waiting on this run is told it was stopped.
 */
export async function cancelRun(ctx: MutationCtx, run: Doc<"runs">): Promise<void> {
  if (run.status !== "running" && run.status !== "waiting") return;
  const now = Date.now();
  const steps = await ctx.db
    .query("runSteps")
    .withIndex("by_run", (q) => q.eq("runId", run._id))
    .take(400);
  const waitedOn: Id<"runs">[] = [];
  for (const step of steps) {
    if (step.status === "running" && step.childRunId) waitedOn.push(step.childRunId);
    if (step.status === "done" || step.status === "failed" || step.status === "skipped") continue;
    await endJobsOf(ctx, step, now);
    await ctx.db.patch(step._id, { status: "skipped", finishedAt: now });
  }
  await ctx.db.patch(run._id, { status: "cancelled", finishedAt: now });
  for (const childId of waitedOn) {
    const child = await ctx.db.get(childId);
    if (child) await cancelRun(ctx, child);
  }
  await runEnded(ctx, run, "cancelled", null, advance);
  await pump(ctx, run.organizationId);
}

/** Ends a stopped run step's jobs that are still waiting or on the toolkit. */
async function endJobsOf(ctx: MutationCtx, step: Doc<"runSteps">, now: number): Promise<void> {
  for (const jobId of step.jobIds) {
    const job = await ctx.db.get(jobId);
    if (!job || job.status === "done" || job.status === "failed") continue;
    // A job the toolkit already has ends here too, so it stops counting toward the
    // team's jobs at once. Otherwise a job that hangs on the toolkit would hold its slot,
    // and the team's next runs would wait, until the dashboard gives up on it hours later.
    // Its result, if one ever comes, is not used.
    const sent = job.status === "running" || job.dispatchedAt !== undefined;
    if (sent) await stopOnToolkit(ctx, job);
    await ctx.db.patch(jobId, {
      status: "failed",
      error: sent
        ? "The run was stopped while the toolkit worked on this job, so its result is not used."
        : "The run was cancelled before this job was sent.",
      finishedAt: now,
    });
    await releaseEndedJob(ctx, jobId);
  }
}

/** Fires when a Wait step's time is up, and lets the run carry on. */
export const wake = internalMutation({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    await finishWait(ctx, args.runStepId);
  },
});

/** Decides an approval step whose time limit has passed. Scheduled by the runner. */
export const approvalTimeUp = internalMutation({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    await decideWhenTimeIsUp(ctx, args.runStepId);
  },
});

/** Starts a booked try for a step that failed. Scheduled by the runner. */
export const retryStep = internalMutation({
  args: { runStepId: v.id("runSteps"), retry: v.number() },
  handler: async (ctx, args) => {
    await retryStepNow(ctx, args.runStepId, args.retry);
  },
});

/** Asks the agent again for a step whose asking failed. Scheduled by the runner. */
export const retryAgentStep = internalMutation({
  args: {
    runStepId: v.id("runSteps"),
    retry: v.number(),
    ask: v.union(v.literal("pick"), v.literal("match"), v.literal("choose"), v.literal("agent")),
  },
  handler: async (ctx, args) => {
    await retryAgentStepNow(ctx, args.runStepId, args.retry, args.ask);
  },
});

/**
 * Starts a finished run over, with the file and data that started it the first time
 * and the automation as it is now. For a run that failed once the cause is fixed.
 */
export const runAgain = mutation({
  args: { runId: v.id("runs") },
  returns: v.id("runs"),
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) throw new ConvexError({ code: "not_found", message: "This run no longer exists." });
    const { userId } = await requireMember(ctx, run.organizationId);
    if (run.status === "running" || run.status === "waiting") {
      throw new ConvexError({ code: "conflict", message: "This run is still going." });
    }
    const automation = await ctx.db.get(run.automationId);
    if (!automation) {
      throw new ConvexError({ code: "not_found", message: "This automation no longer exists." });
    }
    // A test runs its one step again, as it was tested; anything else runs the whole
    // automation as it is now.
    const started = run.test
      ? await startRun(
          ctx,
          { ...automation, nodes: run.nodes, edges: run.edges },
          run.triggerKind,
          run.trigger,
          userId,
          {
            test: run.test,
            // A test from a past run keeps that run's steps before the tested one.
            ...(run.testFrom
              ? { from: { runId: run.testFrom, steps: await stepsBefore(ctx, run) } }
              : {}),
          },
        )
      : await startRun(ctx, automation, run.triggerKind, run.trigger, userId, {
          // The same trigger's steps again, when that trigger is still there.
          ...(run.triggerId &&
          triggersOf(automation as Parameters<typeof triggersOf>[0]).some(
            (each) => each.id === run.triggerId,
          )
            ? { triggerId: run.triggerId }
            : {}),
        });
    if (!started.ok) throw new ConvexError({ code: "invalid_input", message: started.message });
    return started.runId;
  },
});

/** A test's finished steps other than the one it tested, to copy into a test again. */
async function stepsBefore(ctx: MutationCtx, run: Doc<"runs">) {
  const steps = await ctx.db
    .query("runSteps")
    .withIndex("by_run", (q) => q.eq("runId", run._id))
    .take(200);
  return steps.filter((step) => step.nodeId !== run.test);
}

// How many runs the team-wide list reads, newest first.
const TEAM_RUNS = 100;
// How many failed runs one press picks up at most.
const PICK_UP_AT_ONCE = 25;

/**
 * The team's runs across every automation, newest first, for the Runs page: all of
 * them, or only those that failed. Tests of one step are left out. A failed run says
 * which step failed and whether it can be picked up where it stopped.
 */
export const listForTeam = query({
  args: {
    organizationId: v.string(),
    status: v.union(v.literal("all"), v.literal("failed")),
  },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const runs =
      args.status === "failed"
        ? await ctx.db
            .query("runs")
            .withIndex("by_organization_and_status", (q) =>
              q.eq("organizationId", args.organizationId).eq("status", "failed"),
            )
            .order("desc")
            .take(TEAM_RUNS)
        : await ctx.db
            .query("runs")
            .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
            .order("desc")
            .take(TEAM_RUNS);
    const failedCount = (
      await ctx.db
        .query("runs")
        .withIndex("by_organization_and_status", (q) =>
          q.eq("organizationId", args.organizationId).eq("status", "failed"),
        )
        .take(TEAM_RUNS)
    ).filter((run) => run.test === undefined).length;
    const rows = await Promise.all(
      runs
        .filter((run) => run.test === undefined)
        .map(async (run) => {
          const check =
            run.status === "failed" ? pickUpCheck(run, await stepsOf(ctx, run._id)) : null;
          return {
            ...summary(run),
            startedWith: startingFileName(run.trigger),
            failedStep: check?.ok ? check.stepName : null,
            canPickUp: check?.ok ?? false,
            whyNot: check && !check.ok ? check.reason : null,
          };
        }),
    );
    return { runs: rows, failedCount };
  },
});

/**
 * Picks a failed run up where it stopped: what already worked keeps its files and the
 * run carries on from the step that failed, with the automation's settings as they are
 * now when its steps are still the same.
 */
export const pickUp = mutation({
  args: { runId: v.id("runs") },
  returns: v.object({ withCurrentSettings: v.boolean() }),
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) throw new ConvexError({ code: "not_found", message: "This run no longer exists." });
    await requireMember(ctx, run.organizationId);
    const result = await pickUpRun(ctx, run);
    if (!result.ok) throw new ConvexError({ code: "conflict", message: result.reason });
    return { withCurrentSettings: result.withCurrentSettings };
  },
});

/**
 * Picks up several failed runs at once, or every one that can be when no list is
 * given. Runs that cannot be picked up are passed over and counted.
 */
export const pickUpMany = mutation({
  args: { organizationId: v.string(), runIds: v.optional(v.array(v.id("runs"))) },
  returns: v.object({ pickedUp: v.number(), passedOver: v.number(), more: v.boolean() }),
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const candidates = args.runIds
      ? (await Promise.all(args.runIds.map((runId) => ctx.db.get(runId)))).filter(
          (run): run is Doc<"runs"> => run !== null && run.organizationId === args.organizationId,
        )
      : await ctx.db
          .query("runs")
          .withIndex("by_organization_and_status", (q) =>
            q.eq("organizationId", args.organizationId).eq("status", "failed"),
          )
          .order("desc")
          .take(TEAM_RUNS)
          .then((runs) => runs.filter((run) => run.test === undefined));
    let pickedUp = 0;
    let passedOver = 0;
    let more = false;
    for (const run of candidates) {
      if (pickedUp >= PICK_UP_AT_ONCE) {
        more = true;
        break;
      }
      const result = await pickUpRun(ctx, run);
      if (result.ok) pickedUp++;
      else passedOver++;
    }
    return { pickedUp, passedOver, more };
  },
});
