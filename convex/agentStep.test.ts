import { afterEach, describe, expect, test, vi } from "vitest";
import type { Doc } from "./_generated/dataModel";
import { api } from "./_generated/api";
import { fileNames, nowIn } from "./agentStep";
import { addPerson, addTeam, backend } from "./test.setup";

type Node = Doc<"automations">["nodes"][number];

const TOKEN = "a-long-secret-hook-token";
const AGENT_URL = "https://agent.example";
const CLIP = "https://files.example/in/interview%20cut.mp4";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.AGENT_URL;
  delete process.env.MASTRA_JWT_SECRET;
});

/** A webhook automation: an Agent step, then a step that is off and hands its files on. */
async function setUp(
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
  const start = () =>
    t.fetch(`/automations/hook?id=${automationId}&token=${TOKEN}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file_url: CLIP, title: "Episode 4" }),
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
function agentAnswers(answer: unknown, status = 200) {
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

describe("Agent step", () => {
  test("asks the agent with the filled prompt and the run's context, then hands on what it picked", async () => {
    vi.useFakeTimers();
    const asked = agentAnswers({ picked: ["interview cut.mp4"], why: "It opens on the joke." });
    const { t, start, state } = await setUp({
      prompt: "Pick the best teaser for {{trigger.body.title}}.",
      instructions: "Never pick a file over 60 seconds.",
      answer: "pick-files",
    });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(asked).toHaveLength(1);
    expect(asked[0].url).toBe(`${AGENT_URL}/takewon/agent-step`);
    expect(asked[0].auth).toMatch(/^Bearer /);
    const body = asked[0].body as {
      team: string;
      automation: string;
      step: string;
      prompt: string;
      instructions: string;
      answer: string;
      maxRounds: number;
      organizationId: string;
      context: {
        forWhom: string;
        platforms: string[];
        goals: string;
        now: string;
        timeZone: string;
        files: { name: string; url: string; kind: string }[];
      };
    };
    expect(body.team).toBe("Salt House");
    expect(body.automation).toBe("Weekly clips");
    expect(body.step).toBe("Pick the teaser");
    expect(body.prompt).toBe("Pick the best teaser for Episode 4.");
    expect(body.instructions).toBe("Never pick a file over 60 seconds.");
    expect(body.answer).toBe("pick-files");
    expect(body.maxRounds).toBe(10);
    expect(body.organizationId).toBeTruthy();
    expect(body.context.forWhom).toBe("Salt House's own brand");
    expect(body.context.platforms).toEqual(["tiktok"]);
    expect(body.context.goals).toBe("Makes podcast clips.");
    expect(body.context.timeZone).toBe("UTC");
    expect(body.context.now).toMatch(/\d{4}/);
    expect(body.context.files.map(({ name, url, kind }) => ({ name, url, kind }))).toEqual([
      { name: "interview cut.mp4", url: CLIP, kind: "video" },
    ]);

    const { run, agent, after } = await state();
    expect(agent.status).toBe("done");
    expect(agent.answer).toEqual({ picked: ["interview cut.mp4"], why: "It opens on the joke." });
    expect(agent.outputs).toEqual([CLIP]);
    expect(after.outputs).toEqual([CLIP]);
    expect(run.status).toBe("done");
  });

  test("hands on every file it was given when it answers in text", async () => {
    vi.useFakeTimers();
    agentAnswers({ text: "A short post." });
    const { t, start, state } = await setUp({ prompt: "Write a post." });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const { agent } = await state();
    expect(agent.answer).toEqual({ text: "A short post." });
    expect(agent.outputs).toEqual([CLIP]);
  });

  test("a later step reads the answer, and is told what earlier steps made", async () => {
    vi.useFakeTimers();
    const asked = agentAnswers({ text: "A long post about pricing." });
    const { t, start, state } = await setUp({ prompt: "Write a post." }, true, {
      prompt: "Shorten this: {{steps.agent.result.text}}",
    });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked).toHaveLength(2);
    expect(asked[1].body.prompt).toBe("Shorten this: A long post about pricing.");
    expect((asked[1].body.context as { earlier: unknown }).earlier).toEqual([
      { step: "Pick the teaser", result: JSON.stringify({ text: "A long post about pricing." }) },
    ]);
    expect((await state()).run.status).toBe("done");
  });

  test("fills in the run, who it is for and what the starting file says", async () => {
    vi.useFakeTimers();
    const asked = agentAnswers({ text: "x" });
    const { t, start } = await setUp({
      prompt: "For {{client.name}} in {{run.automation}}: {{trigger.transcript}}",
    });
    await t.run(async (ctx) => {
      const team = (await ctx.db.query("teamSettings").first())!.organizationId;
      await ctx.db.insert("spokenWords", {
        organizationId: team,
        source: CLIP,
        words: [
          { t: "Pricing", s: 0, e: 0.4 },
          { t: "matters.", s: 0.4, e: 0.9 },
        ],
        duration: 1,
      });
    });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked[0].body.prompt).toBe(
      "For Salt House's own brand in Weekly clips: [0:00] Pricing matters.",
    );
  });

  test("a run with no project can't fill in the project", async () => {
    vi.useFakeTimers();
    const asked = agentAnswers({ text: "x" });
    const { t, start, state } = await setUp({ prompt: "Write for {{project.name}}." });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked).toHaveLength(0);
    expect((await state()).agent.error).toBe("Nothing to fill in for {{project.name}}.");
  });

  test("Insert data shows the last run's values, to members only", async () => {
    vi.useFakeTimers();
    agentAnswers({ picked: ["interview cut.mp4"], why: "It opens on the joke." });
    const { t, start, maya, automationId } = await setUp({ prompt: "Pick.", answer: "pick-files" });
    const outsider = await addPerson(t, "Outsider");
    expect(await maya.as.query(api.insertData.lastRun, { automationId })).toBeNull();
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const last = await maya.as.query(api.insertData.lastRun, { automationId });
    expect(last?.trigger).toMatchObject({ file_url: CLIP, "body.title": "Episode 4" });
    expect(last?.run).toMatchObject({
      "run.automation": "Weekly clips",
      "client.name": "Salt House's own brand",
    });
    expect(last?.steps.agent).toEqual({
      urls: "1 file",
      "result.picked": "1 item",
      "result.why": "It opens on the joke.",
    });
    expect(await outsider.as.query(api.insertData.lastRun, { automationId })).toBeNull();
  });

  test("a picked name that matches no file hands nothing on", async () => {
    vi.useFakeTimers();
    agentAnswers({ picked: ["made-up.mp4"], why: "Guess." });
    const { t, start, state } = await setUp({ prompt: "Pick one.", answer: "pick-files" });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const { agent } = await state();
    expect(agent.status).toBe("done");
    expect(agent.outputs).toEqual([]);
  });

  test("a step without a prompt fails in plain words, without asking", async () => {
    vi.useFakeTimers();
    const asked = agentAnswers({ text: "x" });
    const { t, start, state } = await setUp({ prompt: "  " });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked).toHaveLength(0);
    const { agent } = await state();
    expect(agent.status).toBe("failed");
    expect(agent.error).toBe("Write the job for the agent in Prompt.");
  });

  test("a placeholder with nothing to fill fails the step", async () => {
    vi.useFakeTimers();
    const asked = agentAnswers({ text: "x" });
    const { t, start, state } = await setUp({ prompt: "Use {{trigger.missing}}." });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked).toHaveLength(0);
    expect((await state()).agent.error).toBe("Nothing to fill in for {{trigger.missing}}.");
  });

  test("an agent server that refuses the request fails the step", async () => {
    vi.useFakeTimers();
    agentAnswers(null, 400);
    const { t, start, state } = await setUp({ prompt: "Write a post." });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const { agent, run } = await state();
    expect(agent.status).toBe("failed");
    expect(agent.error).toBe("The agent did not answer.");
    expect(run.status).toBe("failed");
  });

  test("without an agent server the step says who sets it up", async () => {
    vi.useFakeTimers();
    const { t, start, state } = await setUp({ prompt: "Write a post." }, false);
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await state()).agent.error).toContain("AGENT_URL and MASTRA_JWT_SECRET");
  });
});

describe("what the agent is told", () => {
  test("files are named by the end of their address, numbered when two match", () => {
    expect(
      fileNames(["https://a.example/x/clip%201.mp4", "https://b.example/clip%201.mp4", "nope"]),
    ).toEqual([
      { name: "clip 1.mp4", url: "https://a.example/x/clip%201.mp4" },
      { name: "clip 1.mp4 (2)", url: "https://b.example/clip%201.mp4" },
      { name: "file", url: "nope" },
    ]);
  });

  test("the date is written in the person's time zone, or UTC when it is unknown", () => {
    const at = Date.UTC(2026, 11, 2, 21, 20);
    expect(nowIn("America/Los_Angeles", at)).toBe("Wednesday, December 2, 2026 at 1:20 PM");
    expect(nowIn("Not/AZone", at)).toBe("Wednesday, December 2, 2026 at 9:20 PM");
  });
});
