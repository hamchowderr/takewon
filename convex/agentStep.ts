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
} from "@takewon/automation-core";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import {
  type AgentPaused,
  agentStepTools,
  filledPrompt,
  finishAgentStep,
  pauseAgentStep,
  pickUpAgentStep,
} from "./lib/agentStep";
import { briefOf, startingItemOf } from "./lib/library";
import { wordsFor } from "./lib/moments";
import { fileKindOf } from "./lib/packages";
import { brandOfRun } from "./lib/queue";
import { publishedTeamAgent } from "./teamAgent";
import { answerCost } from "./moments";
import { signAgentToken } from "./reviewAgent";

// The agent may read long transcripts and call tools; give it time.
const AGENT_TIMEOUT_MS = 240_000;
const MAX_FILES = 50;
const MAX_TRANSCRIPT = 200_000;
const MAX_EARLIER = 20_000;

/** A file's name as the agent sees it and picks it by: the end of its address. */
export function fileNames(urls: string[]): { name: string; url: string }[] {
  const seen = new Map<string, number>();
  return urls.map((url) => {
    let name: string;
    try {
      name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "file");
    } catch {
      name = "file";
    }
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return { name: count > 1 ? `${name} (${count})` : name, url };
  });
}

/** What the agent is asked, for a step waiting at "think". */
export const load = internalQuery({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const step = await ctx.db.get(args.runStepId);
    if (!step || step.status !== "running" || step.stage !== "think") return null;
    const run = await ctx.db.get(step.runId);
    if (!run || (run.status !== "running" && run.status !== "waiting")) return null;
    const node = (run.nodes as AutomationNode[]).find((each) => each.id === step.nodeId);
    if (node?.kind !== "agent") return null;
    const steps = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .take(200);
    const byNode = new Map(steps.map((other) => [other.nodeId, other]));
    const filled = await filledPrompt(ctx, run, node, byNode);
    if ("problem" in filled) return { problem: filled.problem };

    const settings = agentStepSettings(node.input);
    const team = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", run.organizationId))
      .first();
    const teamName =
      (await ctx.runQuery(components.betterAuth.deletion.teamName, {
        organizationId: run.organizationId,
      })) ?? "the team";
    const client = run.clientId ? await ctx.db.get(run.clientId) : null;
    const profile = run.startedBy
      ? await ctx.db
          .query("profiles")
          .withIndex("by_user", (q) => q.eq("userId", run.startedBy as string))
          .first()
      : null;
    const agent = await publishedTeamAgent(ctx, run.organizationId);
    const brand = await brandOfRun(ctx, run);

    const files = fileNames(step.outputs.slice(0, MAX_FILES));
    const withWords = [];
    for (const file of files) {
      const heard = await wordsFor(ctx, run.organizationId, file.url);
      withWords.push({
        ...file,
        kind: fileKindOf(file.url) ?? "other",
        details: heard ? `${Math.round(heard.duration)} seconds long.` : "",
        transcript: heard ? transcriptText(heard.words).slice(0, MAX_TRANSCRIPT) : "",
      });
    }
    const earlier = [];
    for (const other of steps) {
      if (other.status !== "done" || other.nodeId === node.id) continue;
      const only =
        other.answer === undefined && other.jobIds.length === 1
          ? await ctx.db.get(other.jobIds[0])
          : null;
      const result = other.answer ?? only?.result;
      if (result === undefined || result === null) continue;
      const otherNode = (run.nodes as AutomationNode[]).find((each) => each.id === other.nodeId);
      earlier.push({
        step: (
          otherNode?.label ??
          (otherNode && nodeTypeOf(otherNode)?.title) ??
          other.nodeId
        ).slice(0, 200),
        result: (typeof result === "string" ? result : JSON.stringify(result)).slice(
          0,
          MAX_EARLIER,
        ),
      });
    }

    const pause = step.agentPause;
    return {
      // A paused run picked up with its tool's result carries on; otherwise it starts.
      ...(pause?.pickedUpAt
        ? {
            resume: {
              runId: pause.runId,
              toolCallId: pause.toolCallId,
              result: pause.result ?? null,
            },
          }
        : {}),
      askedBy: run.startedBy ?? "automation",
      organizationId: run.organizationId,
      files,
      timeZone: profile?.timeZone ?? "UTC",
      request: {
        team: teamName.slice(0, 200),
        automation: run.automationName.slice(0, 200),
        step: (node.label ?? "Agent").slice(0, 200),
        prompt: filled.prompt,
        instructions: settings.instructions,
        answer: settings.answer,
        fields: settings.fields,
        maxRounds: settings.maxRounds,
        ...(team?.agent?.model ? { model: team.agent.model } : {}),
        ...(settings.fallbackModel ? { fallbackModel: settings.fallbackModel } : {}),
        tools: agentStepTools(node),
        teamInstructions: (agent?.content.instructions ?? team?.agent?.houseRules ?? "").slice(
          0,
          8000,
        ),
        skills: (agent?.content.skills ?? []).map((skill) => ({
          name: skill.name,
          description: skill.description,
          instructions: skill.instructions,
          references: (skill.references ?? []).map(({ path, content }) => ({ path, content })),
        })),
        context: {
          forWhom: client?.name ?? `${teamName}'s own brand`,
          brief: (await briefOf(ctx, await startingItemOf(ctx, run))).slice(0, 4000),
          brandKit: BRAND_KEYS.filter((key) => brand[key])
            .map((key) => `${BRAND_WORDS[key]}: ${brand[key]}`)
            .join("\n"),
          platforms: team?.contentGoals?.apps ?? [],
          goals: team?.contentGoals?.kinds.length
            ? `Makes ${team.contentGoals.kinds.join(", ")}.`
            : "",
          files: withWords,
          earlier: earlier.slice(-50),
        },
      },
    };
  },
});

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

/** Asks the agent server for the step's answer, within the run's AI limit. */
export const run = internalAction({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const finish = (
      outcome:
        | { answer: Record<string, unknown>; files: { name: string; url: string }[] }
        | { error: string; tryAgain: boolean },
    ) =>
      ctx.runMutation(internal.agentStep.finish, {
        runStepId: args.runStepId as Id<"runSteps">,
        outcome,
      });
    const loaded = await ctx.runQuery(internal.agentStep.load, { runStepId: args.runStepId });
    if (!loaded) return;
    if ("problem" in loaded) {
      await finish({ error: loaded.problem ?? "", tryAgain: false });
      return;
    }
    const url = process.env.AGENT_URL;
    const secret = process.env.MASTRA_JWT_SECRET;
    if (!url || !secret) {
      await finish({
        error:
          "The agent is not set up on this dashboard yet. Whoever runs the dashboard sets AGENT_URL and MASTRA_JWT_SECRET for Convex.",
        tryAgain: false,
      });
      return;
    }
    const body = {
      ...loaded.request,
      organizationId: loaded.organizationId,
      context: {
        ...loaded.request.context,
        now: nowIn(loaded.timeZone),
        timeZone: loaded.timeZone,
      },
    };
    const text = JSON.stringify(body);
    // Each round reads the whole request again, so the guess grows with the rounds.
    const held = await ctx.runMutation(internal.aiSpend.hold, {
      runStepId: args.runStepId,
      micros: guessCost(body.model ?? "", text.length * body.maxRounds),
    });
    if (!held.ok) {
      await finish({ error: held.message, tryAgain: false });
      return;
    }
    let spent = 0;
    try {
      let response: Response;
      const path = loaded.resume ? "/takewon/agent-step/resume" : "/takewon/agent-step";
      try {
        response = await fetch(new URL(path, url), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${await signAgentToken(secret, loaded.askedBy)}`,
          },
          body: loaded.resume ? JSON.stringify({ ...body, resume: loaded.resume }) : text,
          signal: AbortSignal.timeout(AGENT_TIMEOUT_MS),
        });
      } catch {
        throw new StepError("The agent could not be reached.", true);
      }
      const result = (await response.json().catch(() => null)) as {
        answer?: unknown;
        paused?: AgentPaused;
        usage?: unknown;
        model?: unknown;
      } | null;
      if (result) spent = answerCost(result);
      if (response.ok && result?.paused) {
        // The agent called one of the dashboard's tools: the step waits for it.
        await ctx.runMutation(internal.agentStep.paused, {
          runStepId: args.runStepId,
          paused: {
            runId: String(result.paused.runId),
            toolCallId: String(result.paused.toolCallId),
            tool: String(result.paused.tool),
            input: result.paused.input ?? {},
          },
        });
        return;
      }
      if (!response.ok || !result?.answer || typeof result.answer !== "object") {
        throw new StepError("The agent did not answer.", response.status >= 500);
      }
      await finish({ answer: result.answer as Record<string, unknown>, files: loaded.files });
    } catch (error) {
      if (!(error instanceof StepError)) throw error;
      await finish({ error: error.message, tryAgain: error.tryAgain });
    } finally {
      await ctx.runMutation(internal.aiSpend.settle, { runStepId: args.runStepId, micros: spent });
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
