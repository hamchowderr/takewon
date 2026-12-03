// The Agent step (automation-core agent-step.ts): the team's agent does one job written in
// the step's prompt and answers in the shape its settings ask for. This file starts and
// ends the step; convex/agentStep.ts gathers the run's context and asks the agent server.
import {
  type AutomationNode,
  agentHandsOn,
  agentStepProblem,
  agentStepSettings,
  fillTemplates,
  TemplateError,
} from "@takewon/automation-core";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { runPlaceholders } from "./placeholders";
import { advance, bookAgentRetry, failStep, incomingFiles, templateSteps } from "./runner";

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
  const problem = agentStepProblem(agentStepSettings(node.input));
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
    // The files it was given, until its answer says which go on.
    outputs: incomingFiles(node, run, byNode),
  });
  await ctx.scheduler.runAfter(0, internal.agentStep.run, { runStepId: step._id });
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
  const step = await ctx.db.get(runStepId);
  if (!step || step.status !== "running" || step.stage !== "think") return;
  const run = await ctx.db.get(step.runId);
  if (!run || (run.status !== "running" && run.status !== "waiting")) return;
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
    });
  }
  await advance(ctx, run._id);
}
