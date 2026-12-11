import {
  approvalSettings,
  askedToDecide,
  type AutomationNode,
  limitWords,
  mayDecide,
  type FileLabel,
  nodeTypeOf,
  stepFileLabels,
} from "@takewon/automation-core";
import { decideAgentTool, finishAgentTool } from "./agentStep";
import { getStep } from "@takewon/step-catalog";
import { ConvexError } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { notify } from "./alerts";
import { finishCheck } from "./logic";
import { finishListening } from "./moments";
import { finishLaying, finishLooking } from "./broll";
import { finishCarouselFrames } from "./carousel";
import { finishMotionListening, isMotionKind, isPlaceKind } from "./motion";
import { finishSyncChecks, startSyncChecks } from "./cleanup";
import { finishFootageCheck } from "./footage";
import { closeReviewForStep } from "./reviews";
import { startStageWork } from "../stages";
import { cutClips, saveCaptionedClips } from "./runClips";
import { incomingFiles } from "./runStart";
import { advance, bookRetry, burnCaptions, finishSizes } from "./runner";
import { failStep } from "./runNodes";

/** Called when a job that belongs to a run reaches a final state. */
export async function onJobFinished(ctx: MutationCtx, runStepId: Id<"runSteps">): Promise<void> {
  const step = await ctx.db.get(runStepId);
  if (!step || step.status !== "running") return;
  const run = await ctx.db.get(step.runId);
  if (!run) return;

  const jobs = [];
  for (const jobId of step.jobIds) {
    const job = await ctx.db.get(jobId);
    if (job) jobs.push(job);
  }
  if (jobs.some((job) => job.status === "queued" || job.status === "running")) return;

  // An Agent step's tool: the agent hears how it went, failed or not, and carries on.
  if (step.stage === "paused") {
    await finishAgentTool(ctx, step, jobs);
    return;
  }

  // Clean Up Pauses And Retakes' lip-sync checks: a failed one is not tried again and
  // never fails the step, whose files are already made.
  if (step.stage === "sync") {
    await finishSyncChecks(ctx, step, jobs);
    await advance(ctx, run._id);
    return;
  }

  // A job that failed gets another go before the step is given up on.
  const failures = jobs.filter((job) => job.status === "failed");
  if (failures.length > 0 && (await bookRetry(ctx, run, step, failures))) return;

  if (step.stage === "probe") {
    await cutClips(ctx, run, step, jobs);
    await advance(ctx, run._id);
    return;
  }

  if (step.stage === "words") {
    await saveCaptionedClips(ctx, run, step, jobs);
    await advance(ctx, run._id);
    return;
  }

  if (step.stage === "listen") {
    const node = (run.nodes as AutomationNode[]).find((other) => other.id === step.nodeId);
    if (node?.kind === "step" && node.stepId === "video-caption") {
      await burnCaptions(ctx, run, step, jobs);
      await advance(ctx, run._id);
      return;
    }
    if (node && isPlaceKind(node.kind)) {
      const steps = await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", run._id))
        .take(200);
      await finishMotionListening(
        ctx,
        run,
        step,
        new Map(steps.map((other) => [other.nodeId, other])),
        jobs,
      );
    } else await finishListening(ctx, run, step, jobs);
    await advance(ctx, run._id);
    return;
  }

  if (step.stage === "frames") {
    const steps = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .take(200);
    await finishCarouselFrames(
      ctx,
      run,
      step,
      new Map(steps.map((other) => [other.nodeId, other])),
      jobs,
    );
    await advance(ctx, run._id);
    return;
  }

  if (step.stage === "look") {
    await finishLooking(ctx, run, step, jobs);
    await advance(ctx, run._id);
    return;
  }

  if (step.stage === "lay") {
    await finishLaying(ctx, run, step, jobs);
    await advance(ctx, run._id);
    return;
  }

  if (step.stage === "footage") {
    await finishFootageCheck(ctx, run, step, jobs);
    await advance(ctx, run._id);
    return;
  }

  if (step.stage === "check") {
    await finishCheck(ctx, run, step, jobs);
    await advance(ctx, run._id);
    return;
  }

  if (step.stage === "size") {
    await finishSizes(ctx, run, step, jobs);
    await advance(ctx, run._id);
    return;
  }

  if (step.stage === "hear") {
    const failed = jobs.find((job) => job.status === "failed");
    if (failed) {
      const steps = await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", run._id))
        .take(200);
      await failStep(
        ctx,
        run,
        step,
        new Map(steps.map((other) => [other.nodeId, other])),
        step.heardWords
          ? `Could not transcribe the video to ${(run.nodes as AutomationNode[]).find((one) => one.id === step.nodeId)?.kind === "subtitles" ? "translate its subtitles" : "caption it in another language"}: ${failed.error ?? "the toolkit gave no reason."}`
          : `Could not transcribe the video to find its paid-ad disclosure: ${failed.error ?? "the toolkit gave no reason."}`,
      );
      await advance(ctx, run._id);
      return;
    }
    // The words are read in from the toolkit's transcript files, then the jobs queued.
    await startStageWork(ctx, internal.disclosure.hear, { runStepId: step._id }, true);
    return;
  }

  const failed = jobs.find((job) => job.status === "failed");
  if (failed) {
    const steps = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .take(200);
    await failStep(
      ctx,
      run,
      step,
      new Map(steps.map((other) => [other.nodeId, other])),
      failed.error ?? "The step failed.",
    );
  } else {
    const labels = await variantLabels(ctx, run, step, jobs);
    const kind = (run.nodes as AutomationNode[]).find((other) => other.id === step.nodeId)?.kind;
    // Add Motion Graphics and Add Sound Effects keep the videos that had nothing to draw,
    // unchanged, in `outputs` while the rest render.
    const keptAsIs = kind && isMotionKind(kind) && step.stage === "render" ? step.outputs : [];
    const outputs = [...keptAsIs, ...jobs.flatMap((job) => job.outputs)];
    // Clean Up Pauses And Retakes checks each file's lip sync before it is done.
    if (
      kind === "cleanup" &&
      step.stage === "render" &&
      (await startSyncChecks(ctx, run, step, jobs, { outputs, labels }))
    ) {
      await advance(ctx, run._id);
      return;
    }
    await ctx.db.patch(runStepId, {
      status: "done",
      outputs,
      finishedAt: Date.now(),
      retryError: undefined,
      ...(labels.length > 0 ? { labels } : {}),
    });
  }
  await advance(ctx, run._id);
}

/**
 * The variant codes for a finished step's files ("h02_c01_15s"), built on the codes the
 * run's earlier steps gave the files it worked on. Empty for steps that make none.
 */
async function variantLabels(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  jobs: Doc<"jobs">[],
): Promise<FileLabel[]> {
  const node = (run.nodes as AutomationNode[]).find((other) => other.id === step.nodeId);
  if (node?.kind === "cleanup") {
    // Each job made one file; its code was decided with the plan.
    const codes = (step.cleaned ?? []).flatMap((one) => one.labels);
    return jobs.flatMap((job, at) => {
      const label = codes[at];
      return label ? job.outputs.map((url) => ({ url, label })) : [];
    });
  }
  const definition = node?.stepId ? getStep(node.stepId) : undefined;
  if (!node?.stepId || !definition?.outputLabels) return [];
  const earlier = (
    await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .take(200)
  ).flatMap((other) => other.labels ?? []);
  if (definition.labelsFollow && earlier.length === 0) return [];
  const stepId = node.stepId;
  return stepFileLabels(
    jobs.map((job) => {
      if (job.stepId === stepId) return job;
      // A later stage of the step, such as captions burned in with one quick save: the
      // file it worked on is that save's first input.
      const first = (job.input as { inputs?: { file_url?: unknown }[] } | null)?.inputs?.[0]
        ?.file_url;
      return {
        stepId,
        input:
          definition.primaryInput && typeof first === "string"
            ? { ...node.input, [definition.primaryInput]: first }
            : {},
        outputs: job.outputs,
      };
    }),
    earlier,
  );
}

/**
 * Records the decision on an approval step and moves the run on. `userId` is the person
 * deciding, who must be one of the reviewers it named or a team owner or admin; null when
 * the time limit ran out and the step decided by itself.
 */
export async function decideApproval(
  ctx: MutationCtx,
  step: Doc<"runSteps">,
  approved: boolean,
  userId: string | null,
  /** Why it was sent back, in the reviewer's words, shown as the step's error. */
  reason?: string,
  /** For an Agent step's tool that asks first: settings the person changed. */
  edits?: Record<string, unknown>,
): Promise<void> {
  const run = await ctx.db.get(step.runId);
  if (!run) return;
  if (userId !== null) {
    const team = await ctx.runQuery(components.betterAuth.members.contactsFor, {
      organizationId: run.organizationId,
    });
    const reviewers = step.reviewers ?? [];
    if (!mayDecide(reviewers, team.members, userId)) {
      const names = askedToDecide(reviewers, team.members).map((member) => member.name);
      throw new ConvexError({
        code: "forbidden",
        message: `Only ${names.join(" or ")}, or a team owner or admin, can decide this.`,
      });
    }
  }
  // An Agent step waiting on a tool that asks first carries on either way.
  if (step.agentPause) {
    await decideAgentTool(ctx, step, approved, userId, edits, reason);
    return;
  }
  const steps = await ctx.db
    .query("runSteps")
    .withIndex("by_run", (q) => q.eq("runId", run._id))
    .take(200);
  const byNode = new Map(steps.map((other) => [other.nodeId, other]));
  const node = (run.nodes as AutomationNode[]).find((candidate) => candidate.id === step.nodeId);
  const decided = userId === null ? { decidedAutomatically: true } : { decidedBy: userId };

  if (approved && node) {
    // An approval hands on exactly the files it was shown.
    await ctx.db.patch(step._id, {
      status: "done",
      outputs: incomingFiles(node, run, byNode),
      finishedAt: Date.now(),
      ...decided,
    });
  } else {
    const limit = node ? approvalSettings(node.input).limit : null;
    await failStep(
      ctx,
      run,
      step,
      byNode,
      userId === null
        ? `Nobody decided${limit ? ` within ${limitWords(limit)}` : " in time"}, so it was rejected.`
        : reason?.trim()
          ? `Sent back: ${reason.trim().slice(0, 500)}`
          : "Rejected at the approval step.",
    );
    await ctx.db.patch(step._id, decided);
  }
  // The reviewers no longer need the alert asking them to decide.
  const waiting = await ctx.db
    .query("alerts")
    .withIndex("by_runStep", (q) => q.eq("runStepId", step._id))
    .take(10);
  for (const alert of waiting) await ctx.db.delete(alert._id);
  // Messages in chat apps that asked about it now say how it ended, without buttons.
  await ctx.scheduler.runAfter(0, internal.chatAlerts.settle, { runStepId: step._id });
  // Nobody decided in time: the people who were asked hear what it decided by itself.
  if (userId === null && !run.test) {
    const limit = node ? approvalSettings(node.input).limit : null;
    const within = limit ? ` within ${limitWords(limit)}` : " in time";
    await notify(ctx, {
      organizationId: run.organizationId,
      kind: "approval_timed_out",
      recipients: waiting.find((alert) => alert.kind === "approval_waiting")?.recipients,
      runId: run._id,
      automationId: run.automationId,
      automationName: run.automationName,
      stepName: node ? (node.label ?? nodeTypeOf(node)?.title) : undefined,
      message: approved
        ? `Nobody decided${within}, so it was approved and the run carried on.`
        : `Nobody decided${within}, so it was rejected and the run stopped.`,
      retries: 0,
    });
  }
  await closeReviewForStep(ctx, step._id, approved, userId);
  await advance(ctx, run._id);
}

/** Decides an approval step nobody decided in time, the way its settings say. */
export async function approvalTimeUp(ctx: MutationCtx, runStepId: Id<"runSteps">): Promise<void> {
  const step = await ctx.db.get(runStepId);
  if (!step || step.status !== "waiting_approval") return;
  const run = await ctx.db.get(step.runId);
  if (!run || (run.status !== "running" && run.status !== "waiting")) return;
  const node = (run.nodes as AutomationNode[]).find((candidate) => candidate.id === step.nodeId);
  const approve = node ? approvalSettings(node.input).whenTimeUp === "approve" : false;
  await decideApproval(ctx, step, approve, null);
}
