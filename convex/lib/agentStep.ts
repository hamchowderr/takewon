// The Agent step (automation-core agent-step.ts): the team's agent does one job written in
// the step's prompt and answers in the shape its settings ask for. This file starts and
// ends the step; convex/agentStep.ts gathers the run's context and asks the agent server.
import {
  type AutomationNode,
  agentHandsOn,
  agentToolJob,
  agentToolSpec,
  agentToolsOf,
  agentToolsProblem,
  getNodeType,
  withBrand,
  agentStepProblem,
  agentStepSettings,
  fillTemplates,
  TemplateError,
} from "@takewon/automation-core";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { runPlaceholders } from "./placeholders";
import { fileNames } from "./fileNames";
import { collectUrls } from "./outputs";
import { brandOfRun } from "./queue";
import {
  advance,
  bookAgentRetry,
  enqueueAll,
  failStep,
  incomingFiles,
  templateSteps,
} from "./runner";
import { startStageWork } from "../stages";

type StepsByNode = Map<string, Doc<"runSteps">>;

/** The step's prompt with its placeholders filled in from the run, or why it can't be. */
export async function filledPrompt(
  ctx: QueryCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  byNode: StepsByNode,
): Promise<{ prompt: string } | { problem: string }> {
  const inputs = incomingFiles(node, run, byNode);
  try {
    const text = agentStepSettings(node.input).prompt;
    const prompt = fillTemplates(text, {
      input: inputs[0],
      inputs,
      ...(await runPlaceholders(ctx, run, text)),
      steps: await templateSteps(ctx, run, node, byNode),
    });
    return { prompt: typeof prompt === "string" ? prompt : JSON.stringify(prompt) };
  } catch (error) {
    if (error instanceof TemplateError) return { problem: error.message };
    throw error;
  }
}

/** Starts an "agent" step: checks its settings and prompt, then asks the agent. */
export async function startAgentStep(
  ctx: MutationCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  step: Doc<"runSteps">,
  byNode: StepsByNode,
) {
  const problem =
    agentStepProblem(agentStepSettings(node.input)) ??
    agentToolsProblem(agentToolsOf(node.input.tools));
  if (problem) {
    await failStep(ctx, run, step, byNode, problem);
    return;
  }
  const filled = await filledPrompt(ctx, run, node, byNode);
  if ("problem" in filled) {
    await failStep(ctx, run, step, byNode, filled.problem);
    return;
  }
  await ctx.db.patch(step._id, {
    status: "running",
    stage: "think",
    startedAt: Date.now(),
    agentPause: undefined,
    toolUses: undefined,
    // The files it was given, until its answer says which go on.
    outputs: incomingFiles(node, run, byNode),
  });
  await startStageWork(ctx, internal.agentStep.run, { runStepId: step._id }, false);
}

/**
 * Ends an "agent" step with its answer, or fails it with a plain reason. A failure that
 * may pass, such as the agent server being busy, is tried again while tries are left.
 * Does nothing if the step or its run has moved on meanwhile.
 */
export async function finishAgentStep(
  ctx: MutationCtx,
  runStepId: Id<"runSteps">,
  outcome:
    | { answer: Record<string, unknown>; files: { name: string; url: string }[] }
    | { error: string; tryAgain: boolean },
) {
  const live = await liveStep(ctx, runStepId, "think");
  if (!live) return;
  const { step, run } = live;
  if ("error" in outcome) {
    if (outcome.tryAgain && (await bookAgentRetry(ctx, run, step, outcome.error, "agent"))) return;
    const steps = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .take(200);
    await failStep(
      ctx,
      run,
      step,
      new Map(steps.map((other) => [other.nodeId, other])),
      outcome.error,
    );
  } else {
    const node = (run.nodes as AutomationNode[]).find((each) => each.id === step.nodeId);
    const settings = agentStepSettings(node?.input ?? {});
    await ctx.db.patch(step._id, {
      status: "done",
      finishedAt: Date.now(),
      answer: outcome.answer,
      outputs: agentHandsOn(settings, outcome.files, outcome.answer),
      agentPause: undefined,
    });
  }
  await advance(ctx, run._id);
}

/** The step and its run, while the step is running at `stage` and the run goes on. */
async function liveStep(ctx: MutationCtx, runStepId: Id<"runSteps">, stage: "think" | "paused") {
  const step = await ctx.db.get(runStepId);
  if (!step || step.status !== "running" || step.stage !== stage) return null;
  const run = await ctx.db.get(step.runId);
  if (!run || (run.status !== "running" && run.status !== "waiting")) return null;
  return { step, run };
}

/** What the agent server says when the agent called one of the dashboard's tools. */
export interface AgentPaused {
  runId: string;
  toolCallId: string;
  tool: string;
  input: Record<string, unknown>;
}

/**
 * The tools this step offers its agent, which the dashboard carries out: the team's own
 * steps, run as jobs. The run pauses while one works and picks up when it is done.
 */
export function agentStepTools(node: AutomationNode) {
  return agentToolsOf(node.input.tools).map(agentToolSpec);
}

/**
 * Pauses an Agent step whose agent called one of the dashboard's tools, and starts that
 * tool. Nothing is spent while it waits; the step is marked paused on purpose, so the
 * stuck check leaves it alone however long the tool takes. A tool the step does not offer
 * fails the step.
 */
export async function pauseAgentStep(
  ctx: MutationCtx,
  runStepId: Id<"runSteps">,
  paused: AgentPaused,
) {
  const live = await liveStep(ctx, runStepId, "think");
  if (!live) return;
  const { step, run } = live;
  const node = (run.nodes as AutomationNode[]).find((each) => each.id === step.nodeId);
  const tool = node
    ? agentToolsOf(node.input.tools).find((one) => one.name === paused.tool)
    : undefined;
  if (!tool) {
    const steps = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .take(200);
    await failStep(
      ctx,
      run,
      step,
      new Map(steps.map((other) => [other.nodeId, other])),
      `The agent asked to use ${paused.tool}, which this step does not offer.`,
    );
    await advance(ctx, run._id);
    return;
  }
  await ctx.db.patch(step._id, {
    stage: "paused",
    agentPause: { ...paused, since: Date.now() },
  });
  // A call the tool can't take is told back to the agent at once, which can try again.
  const used = step.toolUses?.[tool.name] ?? 0;
  if (used >= tool.maxUses) {
    await pickUpAgentStep(ctx, runStepId, {
      error: `${tool.name} was already used ${used} time${used === 1 ? "" : "s"}, the most this step allows. Answer without it.`,
    });
    return;
  }
  const job = agentToolJob(tool, paused.input, fileNames(step.outputs));
  if ("problem" in job) {
    await pickUpAgentStep(ctx, runStepId, { error: job.problem });
    return;
  }
  // The team's brand fills whatever the tool's step leaves empty, as on the canvas.
  const nodeType = getNodeType(tool.type);
  const input = nodeType ? withBrand(nodeType, job.input, await brandOfRun(ctx, run)) : job.input;
  const queued = await enqueueAll(ctx, run, step, [{ stepId: job.stepId, input }]);
  if (!queued.ok) {
    await pickUpAgentStep(ctx, runStepId, { error: queued.message });
    return;
  }
  await ctx.db.patch(step._id, {
    jobIds: [...step.jobIds, ...queued.jobIds],
    toolUses: { ...step.toolUses, [tool.name]: used + 1 },
  });
}

/**
 * A tool's job is done: its new files join the ones the agent can use and hand on, and
 * the agent carries on with what the job made, or with why it failed.
 */
export async function finishAgentTool(
  ctx: MutationCtx,
  step: Doc<"runSteps">,
  jobs: Doc<"jobs">[],
) {
  const pause = step.agentPause;
  const last = jobs.at(-1);
  if (!pause || !last) return;
  if (last.status !== "done") {
    await pickUpAgentStep(ctx, step._id, {
      error: `${pause.tool} failed: ${last.error ?? "the toolkit gave no reason"}.`,
    });
    return;
  }
  const made = last.outputs.length ? last.outputs : collectUrls(last.result);
  const outputs = [...step.outputs, ...made.filter((url) => !step.outputs.includes(url))];
  await ctx.db.patch(step._id, { outputs });
  const named = fileNames(outputs);
  await pickUpAgentStep(ctx, step._id, {
    files: named.filter((one) => made.includes(one.url)).map((one) => one.name),
    result: last.result ?? null,
  });
}

/**
 * Picks up a paused Agent step with what its tool gave: the agent carries on from where
 * it stopped. Does nothing if the step is not paused or its run has stopped.
 */
export async function pickUpAgentStep(
  ctx: MutationCtx,
  runStepId: Id<"runSteps">,
  result: unknown,
): Promise<boolean> {
  const live = await liveStep(ctx, runStepId, "paused");
  if (!live?.step.agentPause) return false;
  await ctx.db.patch(runStepId, {
    stage: "think",
    agentPause: { ...live.step.agentPause, result, pickedUpAt: Date.now() },
  });
  await startStageWork(ctx, internal.agentStep.run, { runStepId }, false);
  return true;
}
