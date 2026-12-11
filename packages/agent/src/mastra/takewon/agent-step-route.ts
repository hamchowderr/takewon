import type { Context } from "hono";
import type { z } from "zod";
import { env } from "../../lib/env";
import { MODEL_ALLOWLIST } from "../lib/model-allowlist";
import {
  agentStepAgent,
  agentStepMessage,
  type agentStepRequest,
  type agentStepResume,
  agentStepSystem,
  agentStepTracing,
  answerSchema,
  STEP_FALLBACK,
  STEP_MODEL,
  STEP_SKILLS,
  STEP_TOOLS,
  stepMemory,
} from "./agent-step";
import { dashboardUsage } from "./moments";
import { organizationOf, readRequest, teamContext } from "./route-kit";

type StepRequest = z.infer<typeof agentStepRequest> &
  Partial<Pick<z.infer<typeof agentStepResume>, "resume">>;

type StepResult = Awaited<ReturnType<typeof agentStepAgent.generate>>;

/** The model the step asked for when it is allowed, else the agent server's own. */
export function stepModel(asked: string | undefined | null): string {
  return asked && MODEL_ALLOWLIST.has(asked) ? asked : env.CHAT_MODEL;
}

/** The team's context with the step's model, fallback model, skills and tools set on it. */
async function stepContext(body: unknown, request: StepRequest, model: string) {
  const requestContext = await teamContext(body);
  requestContext.set(STEP_MODEL, model);
  if (request.fallbackModel && MODEL_ALLOWLIST.has(request.fallbackModel)) {
    requestContext.set(STEP_FALLBACK, request.fallbackModel);
  }
  requestContext.set(STEP_SKILLS, request.skills);
  requestContext.set(STEP_TOOLS, request.tools);
  return requestContext;
}

/** Runs the step, or resumes it with the answer to the tool it paused on. */
async function runStep(body: unknown, request: StepRequest, model: string) {
  const memory = stepMemory(request, organizationOf(body));
  const options = {
    ...(memory ? { memory } : {}),
    instructions: agentStepSystem(request),
    requestContext: await stepContext(body, request, model),
    maxSteps: request.maxRounds,
    structuredOutput: { schema: answerSchema(request) },
    tracingOptions: agentStepTracing(request),
  };
  const resume = request.resume;
  if (resume) {
    return agentStepAgent.resumeGenerate(
      { result: resume.result },
      { ...options, runId: resume.runId, toolCallId: resume.toolCallId },
    );
  }
  return agentStepAgent.generate([{ role: "user", content: agentStepMessage(request) }], options);
}

type Paused = { runId: string; toolCallId: string; tool: string; input: unknown };

/** What a paused run waits for, or null when it did not say. */
export function pausedOf(runId: string | undefined, payload: unknown): Paused | null {
  const paused = payload as
    { toolCallId?: string; suspendPayload?: { tool?: string; input?: unknown } } | undefined;
  const tool = paused?.suspendPayload?.tool;
  if (!runId || !paused?.toolCallId || !tool) return null;
  return {
    runId,
    toolCallId: paused.toolCallId,
    tool,
    input: paused.suspendPayload?.input ?? {},
  };
}

/** The reply to the dashboard: paused with what it waits for, or the answer. */
function stepReply(c: Context, result: StepResult, model: string) {
  const extra = {
    rounds: result.steps?.length ?? 1,
    model,
    usage: dashboardUsage(result.usage, result.providerMetadata),
    ...(result.traceId ? { traceId: result.traceId } : {}),
  };
  if (result.finishReason === "suspended") {
    const paused = pausedOf(result.runId, result.suspendPayload);
    if (!paused)
      return c.json({ error: "The agent paused without saying what it waits for." }, 502);
    return c.json({ paused, ...extra });
  }
  if (!result.object) return c.json({ error: "The agent gave no answer." }, 502);
  return c.json({ answer: result.object, ...extra });
}

/**
 * Runs or resumes an Agent step. A finished run answers `{ answer }`; a run that called
 * one of the dashboard's tools answers `{ paused }` with what it asked for. Its state is
 * kept in the agent server's storage, so it can be resumed after a restart.
 */
export async function agentStepHandler(
  c: Context,
  schema: typeof agentStepRequest | typeof agentStepResume,
) {
  const read = await readRequest(c, schema);
  if ("refusal" in read) return read.refusal;
  const request = read.data as StepRequest;
  const model = stepModel(request.model);
  try {
    return stepReply(c, await runStep(read.body, request, model), model);
  } catch {
    return c.json({ error: "The model did not answer." }, 502);
  }
}
