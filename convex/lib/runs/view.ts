import { linkTo, summary } from "./summary";
import type { QueryCtx } from "../../_generated/server";
import type { Doc, Id } from "../../_generated/dataModel";
import { agentToolAskOf } from "../agentStep";
import { agentHistoryOf } from "../agentLog";
import { membersOf, type TeamMembers } from "../members";
import { isMember, requireMember } from "../authz";
import { factsOf } from "../facts";
import { fileNames } from "../fileNames";
import { pickUpCheck } from "../pickUp";
import { cutListOf } from "../exports";
import { outputNamesOf, outputPlatformsOf, startingFileName } from "../outputs";
import { aiLimitOf } from "../../aiSpend";
import { retriesFor } from "../runner";
import { filesShown, wordsToFix } from "../wordFixes";

/** Who is asked to approve a waiting step, as the paid approvals code shows it. */
type ShowApproval<A> = (
  step: Doc<"runSteps">,
  run: Doc<"runs">,
  members: TeamMembers,
  viewer: string,
) => A;

/** What a step made, by kind of step. Null for the kinds it is not. */
function stepResults(step: Doc<"runSteps">) {
  return {
    // For Best Moments: what it picked. For Chapters: the chapters it placed.
    moments: step.moments ?? null,
    chapters: step.chapters ?? null,
    // For Add B-Roll: each cutaway laid over the video, and where its footage is from.
    cutaways: step.cutaways ?? null,
    // For Add Motion Graphics and Add Sound Effects: what it put on each video, and when.
    placed: step.placed ?? null,
    // For Clean Up Pauses And Retakes: what it took out of each video.
    cleaned: step.cleaned ?? null,
    // For Check Footage: each file it checked and what is wrong with it.
    footage: step.footage ?? null,
    // For Length Cuts and Hook And Ending Variants: the paid-ad disclosure kept.
    disclosures: step.disclosures ?? null,
    // For Translate Subtitles: each video's subtitle file in each language.
    subtitles: step.subtitles ?? null,
    pickNote: step.pickNote ?? null,
  };
}

/** How often a step tried again, and, while it waits to, when and why. */
function stepRetries(step: Doc<"runSteps">) {
  return {
    retries: step.retries ?? 0,
    // Set while the step waits to try again.
    retryAt: step.retryAt ?? null,
    retryError: step.retryError ?? null,
  };
}

/**
 * For an Agent step: its answer, the tools it used, and in a test, what it would have
 * sent out.
 */
function agentAnswer(step: Doc<"runSteps">) {
  return {
    answer: step.answer ?? null,
    toolUses: step.toolUses ?? null,
    wouldSend: step.wouldSend ?? null,
  };
}

export async function runView<A>(
  ctx: QueryCtx,
  args: { runId: Id<"runs"> },
  approvalView: ShowApproval<A>,
) {
  const run = await ctx.db.get(args.runId);
  if (!run) return null;
  if (!(await isMember(ctx, run.organizationId))) return null;
  const { userId } = await requireMember(ctx, run.organizationId);
  const all = await ctx.db
    .query("runSteps")
    .withIndex("by_run", (q) => q.eq("runId", args.runId))
    .take(400);
  // The files of an Agent step set to once per file show under that step.
  const steps = all.filter((step) => step.parentStepId === undefined);
  const filesOf = new Map<Id<"runSteps">, Doc<"runSteps">[]>();
  for (const one of all) {
    if (one.parentStepId)
      filesOf.set(one.parentStepId, [...(filesOf.get(one.parentStepId) ?? []), one]);
  }
  const fileNamesOf = new Map(
    fileNames(all.flatMap((step) => (step.agentFile ? [step.agentFile] : []))).map((one) => [
      one.url,
      one.name,
    ]),
  );
  const approvalNodes = new Set(
    (run.nodes as { id: string; kind: string }[])
      // An Agent step can wait on a person too, for a tool that asks first.
      .filter((node) => node.kind === "approval" || node.kind === "agent")
      .map((node) => node.id),
  );
  const members = approvalNodes.size > 0 ? await membersOf(ctx, run.organizationId) : [];
  /** One file of an Agent step set to once per file: how it went and what it answered. */
  const fileView = async (step: Doc<"runSteps">) => ({
    _id: step._id,
    file: fileNamesOf.get(step.agentFile ?? "") ?? "",
    url: step.agentFile ?? "",
    status: step.status,
    error: step.error,
    startedAt: step.startedAt,
    finishedAt: step.finishedAt,
    retries: step.retries ?? 0,
    retryAt: step.retryAt ?? null,
    aiSpent: step.aiSpent ?? null,
    answer: step.answer ?? null,
    toolUses: step.toolUses ?? null,
    wouldSend: step.wouldSend ?? null,
    ...(await agentHistoryOf(ctx, step)),
    // Waiting on a person for a tool that asks first: who is asked.
    approval: step.status === "waiting_approval" ? approvalView(step, run, members, userId) : null,
    toolAsk: agentToolAskOf(step, run),
  });
  const parent = run.parentRunId ? await ctx.db.get(run.parentRunId) : null;
  const started = await ctx.db
    .query("runs")
    .withIndex("by_parentRun", (q) => q.eq("parentRunId", args.runId))
    .take(50);
  return {
    ...summary(run),
    // For a test of one step: the step it tested, and the past run it reused, if any.
    testNode: run.test ?? null,
    testFrom: run.testFrom ?? null,
    // Whether the run's cuts can be opened in a video editor.
    hasCuts: (await cutListOf(ctx, run, steps)) !== null,
    trigger: run.trigger,
    // The file that started the run, by name, when a file did.
    startedWith: startingFileName(run.trigger),
    // Readable names for the run's files, by link.
    outputNames: outputNamesOf(run, steps),
    // The platform each clip was made for, by link, such as "TikTok".
    outputPlatforms: outputPlatformsOf(run, steps),
    // How many times a failed step tries again for this team.
    retryLimit: await retriesFor(ctx, run.organizationId),
    // Whether it can be picked up where it stopped, and from which step, or why not.
    pickUp: run.status === "failed" ? pickUpCheck(run, steps) : null,
    // The edit styles its Edit In A Style steps used, with the strength.
    editStyles: (run.editStyles ?? []).map(({ name, strength }) => ({ name, strength })),
    // The run that started this one, when another run did.
    startedByRun: parent ? linkTo(parent) : null,
    // Runs this one started: by a Run an automation step, or by being followed.
    startedRuns: started.map(linkTo),
    // Waiting for the automation's other runs, when it runs only a few at a time: how
    // many it runs at once. Null when the run is not waiting for its turn.
    waitingForTurn: run.heldForSlot
      ? ((await ctx.db.get(run.automationId))?.runsAtOnce ?? null)
      : null,
    // What the run's AI steps spent, in millionths of a dollar, and the team's limit.
    aiSpent: run.aiSpent ?? 0,
    aiLimit: (await aiLimitOf(ctx, run.organizationId)) ?? null,
    nodes: run.nodes,
    edges: run.edges,
    steps: await Promise.all(
      steps.map(async (step) => {
        const jobs = await Promise.all(step.jobIds.map((jobId) => ctx.db.get(jobId)));
        const asksPerson = approvalNodes.has(step.nodeId);
        const waiting = step.status === "waiting_approval";
        const files = filesOf.get(step._id);
        return {
          _id: step._id,
          nodeId: step.nodeId,
          status: step.status,
          outputs: step.outputs,
          error: step.error,
          startedAt: step.startedAt,
          finishedAt: step.finishedAt,
          jobs: jobs
            .filter((job) => job !== null)
            .map((job) => ({ _id: job._id, status: job.status, outputs: job.outputs })),
          // What the step found out, readable: a transcript, a length. Only for one file,
          // since a list of facts per file would bury the page.
          facts: jobs.length === 1 && jobs[0]?.status === "done" ? factsOf(jobs[0].result) : [],
          stage: step.stage,
          plan: step.plan,
          ...stepResults(step),
          // For a step that asks the AI: what it spent, in millionths of a dollar.
          aiSpent: step.aiSpent ?? null,
          // For an If: the files that left by each way. For a Wait: when it carries on.
          branches: step.branches,
          resumeAt: step.resumeAt,
          // For a Run an automation step: the run it started.
          childRunId: step.childRunId ?? null,
          ...stepRetries(step),
          // For an approval step: who is asked, by when, and who decided.
          // An Agent step shows it only while it waits on a person.
          approval:
            asksPerson && (waiting || !step.agentPause)
              ? approvalView(step, run, members, userId)
              : null,
          // For an approval set to let the reviewer fix the words: the words of each file.
          wordsToFix:
            asksPerson && waiting && !step.agentPause
              ? await wordsToFix(ctx, run, step, await filesShown(ctx, run, step))
              : null,
          // For an Agent step waiting on a tool that asks first: what the agent wants to do.
          toolAsk: agentToolAskOf(step, run),
          ...agentAnswer(step),
          // For an Agent step: what it did, what it ran with, and its trace.
          ...(await agentHistoryOf(ctx, step)),
          // For an Agent step set to once per file: each file, in order. Null otherwise.
          files: files ? await Promise.all(files.map(fileView)) : null,
        };
      }),
    ),
  };
}
