// Starts an Agent step (lib/agentStep.ts ends it).
import {
  type AutomationNode,
  agentStepProblem,
  agentStepSettings,
  agentToolsOf,
  agentToolsProblem,
  fillTemplates,
  TemplateError,
} from "@takewon/automation-core";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { startPerFile } from "./agentFiles";
import { runPlaceholders } from "./placeholders";
import { startStageWork } from "./stageWork";
import { failStep } from "./stepFail";
import { incomingFiles } from "./stepFiles";
import { templateSteps } from "./stepInputs";

type StepsByNode = Map<string, Doc<"runSteps">>;

/** The step's prompt with its placeholders filled in from the run, or why it can't be. */
export async function filledPrompt(
  ctx: QueryCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  byNode: StepsByNode,
  /** For one file of a step that works once per file: that file. */
  file?: string,
): Promise<{ prompt: string } | { problem: string }> {
  const inputs = file ? [file] : incomingFiles(node, run, byNode);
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
  const files = incomingFiles(node, run, byNode);
  // Several files and once per file: each file gets a step of its own.
  if (agentStepSettings(node.input).files === "each" && files.length > 1) {
    await startPerFile(ctx, run, node, step, files);
    return;
  }
  await ctx.db.patch(step._id, {
    status: "running",
    stage: "think",
    startedAt: Date.now(),
    agentPause: undefined,
    toolUses: undefined,
    // The files it was given, until its answer says which go on.
    outputs: files,
  });
  await startStageWork(ctx, internal.agent.agentStep.run, { runStepId: step._id }, false);
}
