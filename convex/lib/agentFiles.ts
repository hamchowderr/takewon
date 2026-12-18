// An Agent step set to once per file (automation-core agent-step.ts) works on each file as
// a step of its own: each "file step" holds one file and runs the job just as a step set to
// once for all does, with its own tools, waits for a person, tries and spend, so the team's
// AI limit counts them all against the run. The Agent step itself waits at the "files"
// stage and starts AGENT_FILES_AT_ONCE of them at a time. Once they have all ended it hands
// on the files of those that worked, and fails only when none did.
import { AGENT_FILES_AT_ONCE, type AutomationNode } from "@takewon/automation-core";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { startStageWork } from "./stageWork";
import { fileNames } from "./fileNames";
import { failStep } from "./stepFail";

/** The node a step works for: its own, or for a file step, its Agent step's. */
export function nodeOfStep(
  run: Pick<Doc<"runs">, "nodes">,
  step: Pick<Doc<"runSteps">, "nodeId" | "forNode">,
): AutomationNode | undefined {
  const id = step.forNode ?? step.nodeId;
  return (run.nodes as AutomationNode[]).find((each) => each.id === id);
}

/** Whether a step is one file of an Agent step that works once per file. */
export function isFileStep(step: Pick<Doc<"runSteps">, "parentStepId">): boolean {
  return step.parentStepId !== undefined;
}

/** Starts an Agent step once per file: one waiting file step for each of `files`. */
export async function startPerFile(
  ctx: MutationCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  step: Doc<"runSteps">,
  files: string[],
) {
  // Starting again (a retry, or picking a failed run up) begins with no files worked on.
  const before = await ctx.db
    .query("runSteps")
    .withIndex("by_run", (q) => q.eq("runId", run._id))
    .take(400);
  for (const old of before) if (old.parentStepId === step._id) await ctx.db.delete(old._id);
  await ctx.db.patch(step._id, {
    status: "running",
    stage: "files",
    startedAt: Date.now(),
    agentPause: undefined,
    toolUses: undefined,
    outputs: [],
  });
  for (const [index, url] of files.entries()) {
    await ctx.db.insert("runSteps", {
      runId: run._id,
      organizationId: run.organizationId,
      nodeId: `${node.id}~${index + 1}`,
      forNode: node.id,
      parentStepId: step._id,
      agentFile: url,
      status: "pending",
      jobIds: [],
      outputs: [url],
      error: null,
      startedAt: null,
      finishedAt: null,
    });
  }
}

/**
 * Moves every Agent step working once per file along: starts its next file steps while
 * fewer than AGENT_FILES_AT_ONCE are going, and ends it once all have ended. Returns
 * whether anything changed, so advance() reads the run again.
 */
export async function tendFileSteps(
  ctx: MutationCtx,
  run: Doc<"runs">,
  steps: Doc<"runSteps">[],
): Promise<boolean> {
  let changed = false;
  for (const parent of steps) {
    if (parent.status !== "running" || parent.stage !== "files") continue;
    const mine = steps.filter((one) => one.parentStepId === parent._id);
    const going = mine.filter(
      (one) => one.status === "running" || one.status === "waiting_approval",
    ).length;
    const waiting = mine.filter((one) => one.status === "pending");
    if (waiting.length > 0 && going < AGENT_FILES_AT_ONCE) {
      for (const one of waiting.slice(0, AGENT_FILES_AT_ONCE - going)) {
        await ctx.db.patch(one._id, { status: "running", stage: "think", startedAt: Date.now() });
        await startStageWork(ctx, internal.agent.agentStep.run, { runStepId: one._id }, false);
      }
      changed = true;
    } else if (going === 0 && waiting.length === 0) {
      await endPerFile(ctx, run, parent, mine, steps);
      changed = true;
    }
  }
  return changed;
}

/**
 * Ends an Agent step whose files have all been worked on: the files of those that worked
 * go on, with each file's answer; it fails only when none worked.
 */
async function endPerFile(
  ctx: MutationCtx,
  run: Doc<"runs">,
  parent: Doc<"runSteps">,
  mine: Doc<"runSteps">[],
  steps: Doc<"runSteps">[],
) {
  const worked = mine.filter((one) => one.status === "done");
  if (worked.length === 0) {
    const first = mine.find((one) => one.error)?.error ?? "No file got an answer.";
    await failStep(
      ctx,
      run,
      parent,
      new Map(steps.filter((one) => !isFileStep(one)).map((one) => [one.nodeId, one])),
      mine.length === 1 ? first : `None of the ${mine.length} files worked. The first: ${first}`,
    );
    return;
  }
  const names = new Map(
    fileNames(mine.map((one) => one.agentFile ?? "")).map((one) => [one.url, one.name]),
  );
  const outputs = [...new Set(worked.flatMap((one) => one.outputs))];
  await ctx.db.patch(parent._id, {
    status: "done",
    finishedAt: Date.now(),
    outputs,
    answer: {
      files: worked.map((one) => ({ file: names.get(one.agentFile ?? "") ?? "", ...one.answer })),
    },
  });
}
