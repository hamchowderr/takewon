import { vi } from "vitest";
import type { Doc } from "../_generated/dataModel";
import { addPerson, addTeam, backend } from "../test.setup";

/**
 * Shared setup for the Agent step tests. Not a function module: the dotted name keeps it
 * out of deploys.
 */

export type Node = Doc<"automations">["nodes"][number];

const TOKEN = "a-long-secret-hook-token";
export const AGENT_URL = "https://agent.example";
export const CLIP = "https://files.example/in/interview%20cut.mp4";

/** A webhook automation: an Agent step, then a step that is off and hands its files on. */
export async function setUp(
  input: Record<string, unknown>,
  agentServer = true,
  next: Record<string, unknown> | null = null,
) {
  if (agentServer) {
    process.env.AGENT_URL = AGENT_URL;
    process.env.MASTRA_JWT_SECRET = "a-shared-secret-for-the-agent-server";
  }
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team]);
  await t.run((ctx) =>
    ctx.db.insert("teamSettings", {
      organizationId: team,
      maxParallelJobs: 4,
      contentGoals: { kinds: ["podcast clips"], apps: ["tiktok"], answeredAt: 1 },
    } as never),
  );
  const agent: Node = {
    id: "agent",
    kind: "agent",
    label: "Pick the teaser",
    input,
    position: { x: 0, y: 0 },
  };
  const after: Node = next
    ? { id: "after", kind: "agent", label: "Shorten it", input: next, position: { x: 220, y: 0 } }
    : {
        id: "after",
        kind: "step",
        stepId: "video-trim",
        input: {},
        position: { x: 220, y: 0 },
        off: true,
      };
  const automationId = await t.run((ctx) =>
    ctx.db.insert("automations", {
      organizationId: team,
      name: "Weekly clips",
      enabled: true,
      trigger: { kind: "webhook" },
      nodes: [agent, after],
      edges: [{ id: "e1", source: "agent", target: "after" }],
      hookToken: TOKEN,
      nextRunAt: null,
      createdBy: maya.id,
      updatedAt: Date.now(),
    }),
  );
  const start = (body: Record<string, unknown> = { file_url: CLIP, title: "Episode 4" }) =>
    t.fetch(`/automations/hook?id=${automationId}&token=${TOKEN}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const state = () =>
    t.run(async (ctx) => {
      const run = (await ctx.db.query("runs").first())!;
      const steps = await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", run._id))
        .collect();
      const of = (id: string) => steps.find((step) => step.nodeId === id)!;
      return { run, agent: of("agent"), after: of("after") };
    });
  return { t, start, state, maya, automationId };
}

/** Answers the agent server's calls with `answer`, and keeps what was asked. */
export function agentAnswers(answer: unknown, status = 200) {
  const asked: { url: string; body: Record<string, unknown>; auth: string | null }[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    asked.push({
      url: String(input),
      body: JSON.parse(String(init?.body)),
      auth: new Headers(init?.headers).get("authorization"),
    });
    return Response.json(
      status === 200
        ? {
            answer,
            model: "anthropic/claude-haiku-5-5",
            usage: { inputTokens: 900, outputTokens: 40 },
          }
        : { error: "no" },
      { status },
    );
  });
  return asked;
}

/** Answers the agent server's calls in turn with `replies`, and keeps what was asked. */
export function agentReplies(replies: { status?: number; body: Record<string, unknown> }[]) {
  const asked: { url: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    // The toolkit takes each job and answers later, when the test finishes it.
    if (!String(input).startsWith(AGENT_URL)) return Response.json({}, { status: 202 });
    asked.push({ url: String(input), body: JSON.parse(String(init?.body)) });
    const reply = replies[Math.min(asked.length, replies.length) - 1];
    return Response.json(
      {
        model: "anthropic/claude-haiku-5-5",
        usage: { inputTokens: 900, outputTokens: 40 },
        ...reply.body,
      },
      { status: reply.status ?? 200 },
    );
  });
  return asked;
}

export const PAUSED = {
  runId: "run_1",
  toolCallId: "toolu_1",
  tool: "trim_video",
  input: { file: "interview cut.mp4", seconds: 30 },
};

/** The team's toolkit, so tool calls can queue jobs. */
export async function connectToolkit(t: ReturnType<typeof backend>) {
  await t.run(async (ctx) => {
    const team = (await ctx.db.query("teamSettings").first())!.organizationId;
    await ctx.db.insert("toolkitConnections", {
      organizationId: team,
      baseUrl: "https://toolkit.example",
      apiKeyCipher: "x",
      apiKeyHint: "abcd",
      status: "ok",
      buildNumber: null,
      lastCheckedAt: 0,
      lastError: null,
      createdBy: "maya",
    });
  });
}

export const TRIM = {
  type: "step:video-trim",
  name: "trim_video",
  whenToUse: "When the clip is too long.",
  fixed: { start: "00:00:00" },
  decides: ["end"],
  maxUses: 1,
};

export const CLIPS = [1, 2, 3, 4].map((n) => `https://files.example/in/part%20${n}.mp4`);

/** Answers each file on its own; the files in `failing` get no answer. */
export function answersPerFile(failing: string[] = []) {
  const asked: string[][] = [];
  vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { context: { files: { url: string }[] } };
    const urls = body.context.files.map((file) => file.url);
    asked.push(urls);
    if (urls.some((url) => failing.includes(url))) {
      return Response.json({ error: "no" }, { status: 400 });
    }
    return Response.json({
      answer: { text: `About ${urls.length} file(s).` },
      model: "anthropic/claude-haiku-5-5",
      usage: { inputTokens: 900, outputTokens: 40 },
    });
  });
  return asked;
}
