// Asks the agent server to carry out an Agent step (lib/agentStep.ts starts and ends it).
// Everything the agent needs goes in one request: the job, the step's settings, the team's
// instructions and skills, and the run's context. The agent server reads nothing back.
import {
  type AutomationNode,
  agentStepSettings,
  BRAND_KEYS,
  BRAND_WORDS,
  guessCost,
  nodeTypeOf,
  transcriptText,
  businessText,
} from "@takewon/automation-core";
import { v } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type QueryCtx,
} from "../_generated/server";
import {
  type AgentPaused,
  agentStepTools,
  finishAgentStep,
  pauseAgentStep,
  pickUpAgentStep,
} from "../lib/agentStep";
import { filledPrompt } from "../lib/agentStart";
import { isFileStep, nodeOfStep } from "../lib/agentFiles";
import { withEntry } from "../lib/agentLog";
import { fileNames } from "../lib/fileNames";
import { briefOf, startingItemOf } from "../lib/library";

export { fileNames };
import { wordsFor } from "../lib/moments";
import { fileKindOf } from "../lib/packages";
import { brandOfRun } from "../lib/queue";
import { publishedTeamAgent } from "../lib/teamAgent/content";
import { answerCost } from "../lib/moments/ask";
import { signAgentToken } from "./reviewAgent";
import { stepAt } from "../lib/runSteps";

// The agent may read long transcripts and call tools; give it time.
const AGENT_TIMEOUT_MS = 240_000;
const MAX_FILES = 50;
const MAX_TRANSCRIPT = 200_000;
const MAX_EARLIER = 20_000;

type Run = Doc<"runs">;
type TeamSettings = Doc<"teamSettings"> | null;
type TeamAgent = Awaited<ReturnType<typeof publishedTeamAgent>>;

/** The time zone of the person who started the run, or UTC. */
async function timeZoneOf(ctx: QueryCtx, startedBy: Run["startedBy"]) {
  if (!startedBy) return "UTC";
  const profile = await ctx.db
    .query("profiles")
    .withIndex("by_user", (q) => q.eq("userId", startedBy as string))
    .first();
  return profile?.timeZone ?? "UTC";
}

/** Each file the step works on, with its kind, length and what is said in it. */
async function filesWithWords(
  ctx: QueryCtx,
  organizationId: string,
  files: ReturnType<typeof fileNames>,
) {
  const withWords = [];
  for (const file of files) {
    const heard = await wordsFor(ctx, organizationId, file.url);
    withWords.push({
      ...file,
      kind: fileKindOf(file.url) ?? "other",
      details: heard ? `${Math.round(heard.duration)} seconds long.` : "",
      transcript: heard ? transcriptText(heard.words).slice(0, MAX_TRANSCRIPT) : "",
    });
  }
  return withWords;
}

/** What an earlier step answered, or what its one job gave back. */
async function earlierResult(ctx: QueryCtx, other: Doc<"runSteps">) {
  if (other.answer !== undefined) return other.answer;
  if (other.jobIds.length !== 1) return undefined;
  return (await ctx.db.get(other.jobIds[0]))?.result;
}

/** A step's name: its label, or its kind's title, or its id. */
function stepName(run: Run, nodeId: string) {
  const node = (run.nodes as AutomationNode[]).find((each) => each.id === nodeId);
  return node?.label ?? (node && nodeTypeOf(node)?.title) ?? nodeId;
}

/** What the run's earlier steps answered, by step name, the last 50. */
async function earlierAnswers(ctx: QueryCtx, run: Run, steps: Doc<"runSteps">[], nodeId: string) {
  const earlier = [];
  for (const other of steps) {
    if (other.status !== "done" || other.nodeId === nodeId || isFileStep(other)) continue;
    const result = await earlierResult(ctx, other);
    if (result === undefined || result === null) continue;
    const text = typeof result === "string" ? result : JSON.stringify(result);
    earlier.push({
      step: stepName(run, other.nodeId).slice(0, 200),
      result: text.slice(0, MAX_EARLIER),
    });
  }
  return earlier.slice(-50);
}

/** The automation's live version when the run started. */
async function automationVersionAt(ctx: QueryCtx, run: Run): Promise<number | null> {
  for await (const version of ctx.db
    .query("automationVersions")
    .withIndex("by_automation_and_number", (q) => q.eq("automationId", run.automationId))
    .order("desc")) {
    if (version._creationTime <= run._creationTime) return version.number;
  }
  return null;
}

/** A paused run picked up with its tool's result carries on; otherwise it starts. */
function resumeOf(pause: Doc<"runSteps">["agentPause"]) {
  if (!pause?.pickedUpAt) return {};
  return {
    resume: { runId: pause.runId, toolCallId: pause.toolCallId, result: pause.result ?? null },
  };
}

/** The team's own instructions, then what it said about its business. */
function teamInstructionsOf(agent: TeamAgent, team: TeamSettings) {
  return [
    agent?.content.instructions ?? team?.agent?.houseRules ?? "",
    businessText(team?.business) ?? "",
  ]
    .filter((part) => part.trim())
    .join("\n\n")
    .slice(0, 8000);
}

function skillsOf(agent: TeamAgent) {
  return (agent?.content.skills ?? []).map((skill) => ({
    name: skill.name,
    description: skill.description,
    instructions: skill.instructions,
    references: (skill.references ?? []).map(({ path, content }) => ({ path, content })),
  }));
}

function brandKitText(brand: Awaited<ReturnType<typeof brandOfRun>>) {
  return BRAND_KEYS.filter((key) => brand[key])
    .map((key) => `${BRAND_WORDS[key]}: ${brand[key]}`)
    .join("\n");
}

function goalsText(team: TeamSettings) {
  const kinds = team?.contentGoals?.kinds ?? [];
  return kinds.length ? `Makes ${kinds.join(", ")}.` : "";
}

/** What the agent is asked, for a step waiting at "think". */
export const load = internalQuery({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const found = await stepAt(ctx, args.runStepId, "think");
    if (!found) return null;
    const { step, run } = found;
    const node = nodeOfStep(run, step);
    if (node?.kind !== "agent") return null;
    const steps = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .take(200);
    const byNode = new Map(steps.map((other) => [other.nodeId, other]));
    const filled = await filledPrompt(ctx, run, node, byNode, step.agentFile);
    if ("problem" in filled) return { problem: filled.problem };

    const parts = await teamParts(ctx, run);
    const files = fileNames(step.outputs.slice(0, MAX_FILES));
    const context = {
      forWhom: parts.client?.name ?? `${parts.teamName}'s own brand`,
      brief: (await briefOf(ctx, await startingItemOf(ctx, run))).slice(0, 4000),
      brandKit: brandKitText(parts.brand),
      platforms: parts.team?.contentGoals?.apps ?? [],
      goals: goalsText(parts.team),
      files: await filesWithWords(ctx, run.organizationId, files),
      earlier: await earlierAnswers(ctx, run, steps, node.id),
    };
    return {
      ran: {
        teamVersion: parts.agent?.number ?? null,
        automationVersion: await automationVersionAt(ctx, run),
      },
      ...resumeOf(step.agentPause),
      askedBy: run.startedBy ?? "automation",
      organizationId: run.organizationId,
      files,
      timeZone: parts.timeZone,
      request: {
        ...stepRequest(run, step, node, parts),
        prompt: filled.prompt,
        context,
      },
    };
  },
});

/** Who the run is for: the team, its settings and agent, the client, the brand. */
async function teamParts(ctx: QueryCtx, run: Run) {
  const team = await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", run.organizationId))
    .first();
  const teamName =
    (await ctx.runQuery(components.betterAuth.deletion.teamName, {
      organizationId: run.organizationId,
    })) ?? "the team";
  return {
    team,
    teamName,
    client: run.clientId ? await ctx.db.get(run.clientId) : null,
    timeZone: await timeZoneOf(ctx, run.startedBy),
    agent: await publishedTeamAgent(ctx, run.organizationId),
    brand: await brandOfRun(ctx, run),
  };
}

/** The step's settings, the team's instructions and skills, and where to trace it. */
function stepRequest(
  run: Run,
  step: Doc<"runSteps">,
  node: AutomationNode,
  { team, teamName, agent }: Awaited<ReturnType<typeof teamParts>>,
) {
  const settings = agentStepSettings(node.input);
  return {
    team: teamName.slice(0, 200),
    automation: run.automationName.slice(0, 200),
    step: (node.label ?? "Agent").slice(0, 200),
    instructions: settings.instructions,
    answer: settings.answer,
    fields: settings.fields,
    maxRounds: settings.maxRounds,
    ...(team?.agent?.model ? { model: team.agent.model } : {}),
    ...(settings.fallbackModel ? { fallbackModel: settings.fallbackModel } : {}),
    tools: agentStepTools(node),
    // Memory for this automation; a test of the step reads it but adds nothing.
    ...(settings.memory ? { memory: { automation: run.automationId, write: !run.test } } : {}),
    trace: {
      run: run._id,
      step: step._id,
      ...(step.agentTraceId ? { traceId: step.agentTraceId } : {}),
    },
    teamInstructions: teamInstructionsOf(agent, team),
    skills: skillsOf(agent),
  };
}

/** "Wednesday, December 2, 2026 at 1:20 PM" in a time zone, or in UTC when it is unknown. */
export function nowIn(timeZone: string, at = Date.now()): string {
  const format = (zone: string) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      dateStyle: "full",
      timeStyle: "short",
    }).format(at);
  try {
    return format(timeZone);
  } catch {
    return format("UTC");
  }
}

class StepError extends Error {
  constructor(
    message: string,
    readonly tryAgain = false,
  ) {
    super(message);
  }
}

type Loaded = Exclude<
  NonNullable<FunctionReturnType<typeof internal.agent.agentStep.load>>,
  { problem: unknown }
>;
type Outcome =
  | { answer: Record<string, unknown>; files: { name: string; url: string }[] }
  | { error: string; tryAgain: boolean };
type AgentReply = {
  answer?: unknown;
  paused?: AgentPaused;
  usage?: unknown;
  model?: unknown;
  rounds?: unknown;
  traceId?: unknown;
} | null;
/** What one call to the agent came to, for the step's history. */
type Call = {
  outcome: "answered" | "paused" | "failed";
  rounds?: number;
  model?: string;
  traceId?: string;
  error?: string;
};

const NOT_SET_UP =
  "The agent is not set up on this dashboard yet. Whoever runs the dashboard sets AGENT_URL and MASTRA_JWT_SECRET for Convex.";

/** The request as sent: the loaded one with the time where the person is. */
function requestBody(loaded: Loaded) {
  return {
    ...loaded.request,
    organizationId: loaded.organizationId,
    context: {
      ...loaded.request.context,
      now: nowIn(loaded.timeZone),
      timeZone: loaded.timeZone,
    },
  };
}

/** Sends the step to the agent server, starting it or carrying on a paused one. */
async function askAgent(
  agent: { url: string; secret: string },
  loaded: Loaded,
  request: { body: object; text: string },
): Promise<{ response: Response; reply: AgentReply }> {
  const path = loaded.resume ? "/takewon/agent-step/resume" : "/takewon/agent-step";
  let response: Response;
  try {
    response = await fetch(new URL(path, agent.url), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${await signAgentToken(agent.secret, loaded.askedBy)}`,
      },
      body: loaded.resume
        ? JSON.stringify({ ...request.body, resume: loaded.resume })
        : request.text,
      signal: AbortSignal.timeout(AGENT_TIMEOUT_MS),
    });
  } catch {
    throw new StepError("The agent could not be reached.", true);
  }
  const reply = (await response.json().catch(() => null)) as AgentReply;
  return { response, reply };
}

/** Keeps the rounds, model and trace the agent reported. */
function noteReply(call: Call, reply: AgentReply) {
  if (typeof reply?.rounds === "number") call.rounds = reply.rounds;
  if (typeof reply?.model === "string") call.model = reply.model.slice(0, 100);
  if (typeof reply?.traceId === "string" && /^[0-9a-f]{1,32}$/.test(reply.traceId)) {
    call.traceId = reply.traceId;
  }
}

/** The tool call the agent paused on, as the step keeps it. */
function pausedOn(paused: AgentPaused) {
  return {
    runId: String(paused.runId),
    toolCallId: String(paused.toolCallId),
    tool: String(paused.tool),
    input: paused.input ?? {},
  };
}

/** Asks the agent server for the step's answer, within the run's AI limit. */
export const run = internalAction({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const finish = (outcome: Outcome) =>
      ctx.runMutation(internal.agent.agentStep.finish, {
        runStepId: args.runStepId as Id<"runSteps">,
        outcome,
      });
    const loaded = await ctx.runQuery(internal.agent.agentStep.load, { runStepId: args.runStepId });
    if (!loaded) return;
    if ("problem" in loaded) {
      await finish({ error: loaded.problem ?? "", tryAgain: false });
      return;
    }
    const url = process.env.AGENT_URL;
    const secret = process.env.MASTRA_JWT_SECRET;
    if (!url || !secret) {
      await finish({ error: NOT_SET_UP, tryAgain: false });
      return;
    }
    const body = requestBody(loaded);
    const text = JSON.stringify(body);
    // Each round reads the whole request again, so the guess grows with the rounds.
    const held = await ctx.runMutation(internal.agent.aiSpend.hold, {
      runStepId: args.runStepId,
      micros: guessCost(body.model ?? "", text.length * body.maxRounds),
    });
    if (!held.ok) {
      await finish({ error: held.message, tryAgain: false });
      return;
    }
    let spent = 0;
    const startedAt = Date.now();
    const call: Call = { outcome: "failed" };
    try {
      const { response, reply } = await askAgent({ url, secret }, loaded, { body, text });
      if (reply) spent = answerCost(reply);
      noteReply(call, reply);
      if (response.ok && reply?.paused) {
        call.outcome = "paused";
        // The agent called one of the dashboard's tools: the step waits for it.
        await ctx.runMutation(internal.agent.agentStep.paused, {
          runStepId: args.runStepId,
          paused: pausedOn(reply.paused),
        });
        return;
      }
      if (!response.ok || !reply?.answer || typeof reply.answer !== "object") {
        throw new StepError("The agent did not answer.", response.status >= 500);
      }
      call.outcome = "answered";
      await finish({ answer: reply.answer as Record<string, unknown>, files: loaded.files });
    } catch (error) {
      if (!(error instanceof StepError)) throw error;
      call.error = error.message;
      await finish({ error: error.message, tryAgain: error.tryAgain });
    } finally {
      await ctx.runMutation(internal.agent.aiSpend.settle, {
        runStepId: args.runStepId,
        micros: spent,
      });
      await ctx.runMutation(internal.agent.agentStep.noted, {
        runStepId: args.runStepId,
        call: { ...call, at: startedAt, ms: Date.now() - startedAt, spent },
        ran: loaded.ran,
      });
    }
  },
});

export const finish = internalMutation({
  args: {
    runStepId: v.id("runSteps"),
    outcome: v.union(
      v.object({
        answer: v.record(v.string(), v.any()),
        files: v.array(v.object({ name: v.string(), url: v.string() })),
      }),
      v.object({ error: v.string(), tryAgain: v.boolean() }),
    ),
  },
  handler: async (ctx, args) => {
    await finishAgentStep(ctx, args.runStepId, args.outcome);
  },
});

export const paused = internalMutation({
  args: {
    runStepId: v.id("runSteps"),
    paused: v.object({
      runId: v.string(),
      toolCallId: v.string(),
      tool: v.string(),
      input: v.record(v.string(), v.any()),
    }),
  },
  handler: async (ctx, args) => {
    const { runId, toolCallId, tool, input } = args.paused;
    await pauseAgentStep(ctx, args.runStepId, { runId, toolCallId, tool, input });
  },
});

/** A dashboard tool has done its work: the paused agent carries on with the result. */
export const pickUp = internalMutation({
  args: { runStepId: v.id("runSteps"), result: v.any() },
  handler: async (ctx, args) => {
    await pickUpAgentStep(ctx, args.runStepId, args.result);
  },
});

/**
 * Keeps one call to the agent in the step's history, with the versions it ran with and the
 * trace, and writes it to the logs with the trace id so the trace can be found from there.
 */
export const noted = internalMutation({
  args: {
    runStepId: v.id("runSteps"),
    call: v.object({
      at: v.number(),
      ms: v.number(),
      outcome: v.union(v.literal("answered"), v.literal("paused"), v.literal("failed")),
      rounds: v.optional(v.number()),
      model: v.optional(v.string()),
      spent: v.number(),
      traceId: v.optional(v.string()),
      error: v.optional(v.string()),
    }),
    ran: v.object({
      teamVersion: v.union(v.null(), v.number()),
      automationVersion: v.union(v.null(), v.number()),
    }),
  },
  handler: async (ctx, args) => {
    const step = await ctx.db.get(args.runStepId);
    if (!step) return;
    const { traceId, ...call } = args.call;
    await ctx.db.patch(step._id, {
      agentLog: withEntry(step, { kind: "asked", ...call }),
      agentRan: step.agentRan ?? { ...args.ran, ...(call.model ? { model: call.model } : {}) },
      ...(traceId && !step.agentTraceId ? { agentTraceId: traceId } : {}),
    });
    console.log(
      `agent step ${call.outcome}: run ${step.runId}, step ${step._id}, ${call.rounds ?? 0} rounds, ${call.ms} ms, trace ${traceId ?? step.agentTraceId ?? "none"}`,
    );
  },
});
