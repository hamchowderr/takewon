// Starts a run's steps: each kind of step has its own starter, called when the steps
// before it are done.
import {
  CAROUSEL_FRAME_LAYOUTS,
  carouselNodeSettings,
  EDIT_STYLE_KIND,
  type AutomationEdge,
  type AutomationNode,
  approvalLimitMs,
  approvalSettings,
  askedToDecide,
  failsOver,
  isWorkflowReview,
  limitWords,
  nodeTypeOf,
} from "@takewon/automation-core";
import { components, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { startAgentStep } from "./agentStart";
import { notify } from "./alerts";
import { startAutomationStep } from "./chain";
import { cutListOf } from "./exports";
import { startFootageCheck } from "./footage";
import { startIf, startWait } from "./logic";
import { startListening } from "./moments";
import { isPlaceKind } from "./motionKinds";
import { openReviewForApproval } from "./reviews";
import { type Advance } from "./runSteps";
import { startClips, startToolkitStep } from "./runToolkitStep";
import { startSend } from "./send";
import { failStep } from "./stepFail";
import { filesFor, incomingFiles } from "./stepFiles";
import { startSubtitles } from "./subtitles";

export async function startNode(
  ctx: MutationCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  step: Doc<"runSteps">,
  byNode: Map<string, Doc<"runSteps">>,
  /** Moves a run on: a "Run an automation" step starts its run's first steps with it. */
  advance: Advance,
) {
  const now = Date.now();

  // A step that is turned off does none of its work and hands its files straight on, and
  // so does Follow the speaker when the Clips step before it already followed each clip.
  const doneBefore = [...byNode.values()].some((other) => other.doneFor?.includes(node.id));
  if ((node.off && node.kind !== "if") || doneBefore) {
    await ctx.db.patch(step._id, {
      status: "done",
      outputs: incomingFiles(node, run, byNode),
      startedAt: now,
      finishedAt: now,
    });
    return;
  }

  // A workflow's review is for files that go out, so a run that already failed skips it.
  if (isWorkflowReview(node)) {
    const failed = [...byNode.values()].some(
      (other) =>
        other.status === "failed" && !failsOver(other.nodeId, run.edges as AutomationEdge[]),
    );
    if (failed) {
      await ctx.db.patch(step._id, { status: "skipped", startedAt: now, finishedAt: now });
      return;
    }
  }

  if (node.kind === "approval") {
    await startApproval(ctx, run, node, step, incomingFiles(node, run, byNode));
    return;
  }

  if (node.kind === "clips") {
    await startClips(ctx, run, node, step, byNode, filesFor("video", node, run, byNode));
    return;
  }

  if (
    node.kind === "moments" ||
    node.kind === "chapters" ||
    node.kind === "broll" ||
    node.kind === "broll-plan" ||
    node.kind === "motion-plan" ||
    node.kind === "carousel"
  ) {
    // Chapters reads speech, so an audio file will do; moments are cut from a video, and
    // B-Roll is laid over one.
    // A carousel needs only speech too, unless its slides show pictures from the video.
    const kind =
      node.kind === "chapters" ||
      (node.kind === "carousel" &&
        !CAROUSEL_FRAME_LAYOUTS.includes(carouselNodeSettings(node.input).layout))
        ? "media"
        : "video";
    await startListening(ctx, run, node, step, byNode, filesFor(kind, node, run, byNode));
    return;
  }

  if (isPlaceKind(node.kind)) {
    await startListening(ctx, run, node, step, byNode, filesFor("video", node, run, byNode));
    return;
  }

  if (node.kind === "footage-check") {
    await startFootageCheck(ctx, run, node, step, byNode);
    return;
  }

  if (node.kind === "subtitles") {
    await startSubtitles(ctx, run, node, step, byNode);
    return;
  }

  if (node.kind === "if") {
    await startIf(ctx, run, node, step, byNode);
    return;
  }

  if (node.kind === "wait") {
    await startWait(ctx, run, node, step, byNode);
    return;
  }

  if (node.kind === "send") {
    await startSend(ctx, run, node, step, byNode);
    return;
  }

  if (node.kind === "agent") {
    await startAgentStep(ctx, run, node, step, byNode);
    return;
  }

  if (node.kind === "automation") {
    await startAutomationStep(
      ctx,
      run,
      node,
      step,
      byNode,
      incomingFiles(node, run, byNode),
      advance,
    );
    return;
  }

  if (node.kind === EDIT_STYLE_KIND) {
    // Its style was laid onto the steps after it when the run started; it hands its files on.
    await ctx.db.patch(step._id, {
      status: "done",
      outputs: incomingFiles(node, run, byNode),
      startedAt: now,
      finishedAt: now,
    });
    return;
  }

  if (node.kind === "export") {
    // The timeline files are made from the cuts when someone downloads them, so all this
    // step does is make sure there are cuts to open, and hand its files on.
    if (!(await cutListOf(ctx, run, [...byNode.values()]))) {
      await failStep(
        ctx,
        run,
        step,
        byNode,
        "No cuts reached this step. Put it after a step that cuts the recording, such as Clips for a platform or Best Moments.",
      );
      return;
    }
    await ctx.db.patch(step._id, {
      status: "done",
      outputs: incomingFiles(node, run, byNode),
      startedAt: now,
      finishedAt: now,
    });
    return;
  }

  await startToolkitStep(ctx, run, node, step, byNode);
}

/**
 * Pauses the run at an approval step: opens a review room with the files, tells the
 * people asked to decide (in the bell and by email), and books the time limit if it has
 * one.
 */
export async function startApproval(
  ctx: MutationCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  step: Doc<"runSteps">,
  files: string[],
) {
  const now = Date.now();
  const { reviewers, limit, whenTimeUp } = approvalSettings(node.input);
  const limitMs = approvalLimitMs(node.input);
  const decideBy = limitMs === null ? undefined : now + limitMs;
  await ctx.db.patch(step._id, {
    status: "waiting_approval",
    startedAt: now,
    reviewers,
    decideBy,
  });
  if (decideBy !== undefined) {
    await ctx.scheduler.runAt(decideBy, internal.automations.runs.approvalTimeUp, {
      runStepId: step._id,
    });
  }
  await openReviewForApproval(ctx, run, step, files);

  const team = await ctx.runQuery(components.betterAuth.members.contactsFor, {
    organizationId: run.organizationId,
  });
  const named = askedToDecide(reviewers, team.members);
  // With nobody named, or nobody named still on the team, the whole team is asked.
  const everyone = !team.members.some((member) => reviewers.includes(member.userId));
  await notify(ctx, {
    organizationId: run.organizationId,
    kind: "approval_waiting",
    recipients: everyone ? undefined : named.map((member) => member.userId),
    runStepId: step._id,
    runId: run._id,
    automationId: run.automationId,
    automationName: run.automationName,
    stepName: node.label ?? nodeTypeOf(node)?.title,
    message: limit
      ? `If nobody decides within ${limitWords(limit)}, it is ${whenTimeUp === "approve" ? "approved" : "rejected"} by itself.`
      : "It waits until someone approves or rejects it.",
    retries: 0,
  });
}
