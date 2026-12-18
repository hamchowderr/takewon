import { api } from "@convex/_generated/api";
import {
  type AutomationNode,
  BRANCH_LABELS,
  BRAND_WORDS,
  coveredByWorkflow,
  IF_BRANCHES,
  isWorkflowReview,
  nodeTypeOf,
  waitsForRun,
} from "@takewon/automation-core";
import type { FunctionReturnType } from "convex/server";

type RunStep = NonNullable<FunctionReturnType<typeof api.automations.runs.get>>["steps"][number];

type AgentFile = NonNullable<RunStep["files"]>[number];

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const timeOnly = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

/** A moment as a person says it: just the time when it is today, the date too when it is not. */
export function until(moment: number): string {
  const today = new Date().toDateString() === new Date(moment).toDateString();
  return today ? timeOnly.format(moment) : when.format(moment);
}

/**
 * What a logic step did, in a few words: which way an If sent its files, or when a Wait
 * carries on. Null for every other step.
 */
export function logicNote(step: {
  status: string;
  branches?: Record<string, string[]>;
  stage?: string;
  resumeAt?: number;
}): string | null {
  if (step.branches) {
    const went = IF_BRANCHES.filter((way) => (step.branches?.[way]?.length ?? 0) > 0);
    const total = went.reduce((sum, way) => sum + step.branches![way].length, 0);
    if (total === 1) return `Went ${BRANCH_LABELS[went[0]]}`;
    return went.map((way) => `${step.branches![way].length} ${BRANCH_LABELS[way]}`).join(", ");
  }
  if (step.stage === "check" && step.status === "running") return "Reading the files";
  if (step.stage === "listen" && step.status === "running") return "Transcribing";
  if (step.stage === "pick" && step.status === "running") return "Reading the transcript";
  if (step.stage === "size" && step.status === "running") return "Reading each video's shape";
  if (step.stage === "place" && step.status === "running") return "Placing the pieces";
  if (step.stage === "render" && step.status === "running") return "Drawing on the video";
  if (step.stage === "sync" && step.status === "running") return "Checking lip sync";
  if (step.stage === "wait" && step.status === "running" && step.resumeAt) {
    return `Until ${until(step.resumeAt)}`;
  }
  return null;
}

/** What an If did with its files, as a sentence. */
function sortedSentence(branches: Record<string, string[]>): string {
  const counts = IF_BRANCHES.map(
    (way) => [BRANCH_LABELS[way], branches[way]?.length ?? 0] as const,
  );
  const total = counts.reduce((sum, [, count]) => sum + count, 0);
  if (total === 1) return `The file went out by ${counts.find(([, count]) => count === 1)![0]}.`;
  return `${counts
    .map(([label, count]) => `${count} ${count === 1 ? "file" : "files"} went out by ${label}`)
    .join(", ")}.`;
}

/** One line under a step's name saying what happened there; the first part that has a say wins. */
export function stepSentence(
  node: AutomationNode,
  step: RunStep,
  runStatus: string,
  failsOver = false,
): string {
  if (step.status === "skipped") return skippedSentence(node, step, runStatus);
  if (step.status === "pending") return "Not reached yet.";
  return (
    passedOnSentence(node) ??
    flowSentence(node, step) ??
    progressSentence(step, failsOver) ??
    doneSentence(node, step)
  );
}

/** A step no file reached. */
function skippedSentence(node: AutomationNode, step: RunStep, runStatus: string): string {
  if (isWorkflowReview(node) && runStatus === "failed") {
    return "Not needed, since the run had already failed.";
  }
  if (runStatus === "cancelled") return "The run was stopped first.";
  // Passed over itself, with files waiting for it, for want of a brand item such as music.
  const nodeType = step.startedAt ? nodeTypeOf(node) : undefined;
  const wanted = nodeType?.skipsWithout ? nodeType.brand?.[nodeType.skipsWithout] : undefined;
  if (wanted) {
    return `Passed over until your team adds its ${BRAND_WORDS[wanted]} on the Brand page.`;
  }
  return "No files came this way.";
}

/** A step that let its files straight through. */
function passedOnSentence(node: AutomationNode): string | null {
  if (coveredByWorkflow(node)) {
    return "Passed straight on: the workflow's one review at the end covers it.";
  }
  if (node.off) return "Turned off, so its files went straight on.";
  return null;
}

/** Steps that steer the files rather than make them: If, Wait, Agent, approvals, other runs. */
function flowSentence(node: AutomationNode, step: RunStep): string | null {
  return logicSentence(node, step) ?? waitingSentence(node, step);
}

/** An If, a Wait, or a logic step still at work. */
function logicSentence(node: AutomationNode, step: RunStep): string | null {
  if (node.kind === "if" && step.branches) return sortedSentence(step.branches);
  if (node.kind === "wait" && step.resumeAt) {
    const verb = step.status === "done" ? "Carried" : "Carries";
    return `${verb} on at ${until(step.resumeAt)}.`;
  }
  const note = logicNote(step);
  return note ? `${note}.` : null;
}

/** An Agent's files, an approval, or another automation's run. */
function waitingSentence(node: AutomationNode, step: RunStep): string | null {
  // An Agent step set to once per file: how many files have their answer.
  if (step.files && step.status !== "failed") return agentFilesSentence(step.files, step.status);
  if (step.status === "waiting_approval") {
    return step.toolAsk
      ? "Waiting for someone to approve a tool the agent wants to use."
      : "Waiting for someone to check the files.";
  }
  if (node.kind === "automation" && step.status !== "failed") return runStepSentence(node, step);
  if (node.kind === "approval") return APPROVAL_SENTENCE[step.status] ?? "";
  return null;
}

const APPROVAL_SENTENCE: Record<string, string> = { done: "Approved.", failed: "Not approved." };

/** A step that starts another automation's run. */
function runStepSentence(node: AutomationNode, step: RunStep): string {
  if (step.status === "running") return "Waiting for its run to finish.";
  return waitsForRun(node)
    ? "Its run finished, and its files carried on from here."
    : "Started its run, and carried on without waiting.";
}

/** A step still at work, or one that stopped. */
function progressSentence(step: RunStep, failsOver: boolean): string | null {
  if (step.status === "running") {
    if (step.retryAt) return "Waiting to try again.";
    const finished = step.jobs.filter((job) => job.status === "done").length;
    return step.jobs.length > 1
      ? `${finished} of ${step.jobs.length} files finished.`
      : "Working on it.";
  }
  if (step.status === "failed") {
    return failsOver ? "Failed, so its files went the way for when it fails." : "Stopped here.";
  }
  return null;
}

/** A step that finished: what it made. */
function doneSentence(node: AutomationNode, step: RunStep): string {
  // Add Motion Graphics or Add Sound Effects with nothing to put on a video says so.
  if ((node.kind === "motion" || node.kind === "sound-effects") && step.pickNote) {
    return step.pickNote;
  }
  const made = showsFiles(node) ? step.outputs.length : 0;
  if (made === 1) return "Made 1 file.";
  if (made > 1) return `Made ${made} files.`;
  return "Finished.";
}

/** Steps whose own files are shown on the run page: plain steps and the clip cutters. */
export function showsFiles(node: AutomationNode) {
  return node.kind === "step" || node.kind === "clips" || node.kind === "moments";
}

/** How far an Agent step set to once per file has got, as one line under its name. */
function agentFilesSentence(files: AgentFile[], status: string): string {
  const asking = files.filter((file) => file.status === "waiting_approval").length;
  if (asking > 0) {
    return `Waiting for someone to approve a tool the agent wants to use, for ${asking} ${asking === 1 ? "file" : "files"}.`;
  }
  const answered = files.filter((file) => file.status === "done").length;
  const of = `${answered} of ${files.length} ${files.length === 1 ? "file" : "files"}`;
  if (status === "running") return `Answered for ${of} so far.`;
  if (status === "failed") return "No file got an answer.";
  return `Answered for ${of}.`;
}
