import { afterEach, describe, expect, test, vi } from "vitest";
import type { Doc } from "./_generated/dataModel";
import { api, internal } from "./_generated/api";
import { fileNames, nowIn } from "./agentStep";

import { isStuck, STUCK_AFTER_MS } from "./stuck";
import { addPerson, addTeam, backend } from "./test.setup";
import { templateSteps } from "./lib/runNodes";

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

  test("asks with the automation's memory only when the step's memory is on", async () => {
    vi.useFakeTimers();
    const off = agentAnswers({ text: "A short post." });
    const plain = await setUp({ prompt: "Write a post." });
    await plain.start();
    await plain.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(off[0].body).not.toHaveProperty("memory");

    const on = agentAnswers({ text: "A short post." });
    const kept = await setUp({ prompt: "Write a post.", memory: true });
    await kept.start();
    await kept.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(on[0].body.memory).toEqual({ automation: kept.automationId, write: true });
  });

  test("a test of the step reads the automation's memory but adds nothing", async () => {
    vi.useFakeTimers();
    const asked = agentAnswers({ text: "A short post." });
    const { t, start, state, automationId } = await setUp({
      prompt: "Write a post.",
      memory: true,
    });
    await start();
    const { run } = await state();
    await t.run((ctx) => ctx.db.patch(run._id, { test: "agent" }));
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked[0].body.memory).toEqual({ automation: automationId, write: false });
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
      "answer.picked": "1 item",
      "answer.why": "It opens on the joke.",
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

  test("an agent server that cannot be reached says so", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      if (!String(input).startsWith(AGENT_URL)) return Response.json({}, { status: 202 });
      throw new TypeError("fetch failed");
    });
    const { t, start, state } = await setUp({ prompt: "Write a post." });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const { agent } = await state();
    expect(agent.status).toBe("failed");
    expect(agent.error).toBe("The agent could not be reached.");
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

/** Answers the agent server's calls in turn with `replies`, and keeps what was asked. */
function agentReplies(replies: { status?: number; body: Record<string, unknown> }[]) {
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

const PAUSED = {
  runId: "run_1",
  toolCallId: "toolu_1",
  tool: "trim_video",
  input: { file: "interview cut.mp4", seconds: 30 },
};

describe("an Agent step that pauses for the dashboard", () => {
  /** A run whose Agent step is paused on a tool, as if the tool were still working. */
  async function pausedRun() {
    const setup = await setUp({ prompt: "Trim the best part." });
    agentReplies([{ body: { answer: { text: "unused" } } }]);
    await setup.start();
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    const { agent, run } = await setup.state();
    await setup.t.run(async (ctx) => {
      await ctx.db.patch(run._id, { status: "running" });
      await ctx.db.patch(agent._id, {
        status: "running",
        stage: "paused",
        answer: undefined,
        finishedAt: null,
        startedAt: Date.now(),
        agentPause: { ...PAUSED, since: Date.now() },
      });
    });
    return { ...setup, stepId: agent._id };
  }

  test("is told which tools it has, and a tool the step does not offer fails it plainly", async () => {
    vi.useFakeTimers();
    const asked = agentReplies([{ body: { paused: PAUSED } }]);
    const { t, start, state } = await setUp({ prompt: "Trim the best part." });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked).toHaveLength(1);
    expect(asked[0].body.tools).toEqual([]);
    const { agent, run } = await state();
    expect(agent.status).toBe("failed");
    expect(agent.error).toBe("The agent asked to use trim_video, which this step does not offer.");
    expect(run.status).toBe("failed");
  });

  test("picks up where it stopped with the tool's result, and answers", async () => {
    vi.useFakeTimers();
    const { t, state, stepId } = await pausedRun();
    const asked = agentReplies([{ body: { answer: { text: "Trimmed to 30 seconds." } } }]);
    await t.mutation(internal.agentStep.pickUp, {
      runStepId: stepId,
      result: { urls: ["https://files.example/out/trim.mp4"] },
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(asked).toHaveLength(1);
    expect(asked[0].url).toBe(`${AGENT_URL}/takewon/agent-step/resume`);
    expect(asked[0].body.resume).toEqual({
      runId: "run_1",
      toolCallId: "toolu_1",
      result: { urls: ["https://files.example/out/trim.mp4"] },
    });
    // The same job goes with it, so the agent carries on with the same settings.
    expect(asked[0].body.prompt).toBe("Trim the best part.");
    const { agent, run } = await state();
    expect(agent.status).toBe("done");
    expect(agent.answer).toEqual({ text: "Trimmed to 30 seconds." });
    expect(agent.agentPause).toBeUndefined();
    expect(run.status).toBe("done");
  });

  test("can pause again after it is picked up", async () => {
    vi.useFakeTimers();
    const { t, state, stepId } = await pausedRun();
    const again = { ...PAUSED, toolCallId: "toolu_2", input: { file: "trim.mp4", seconds: 15 } };
    agentReplies([{ body: { paused: again } }]);
    await t.mutation(internal.agentStep.pickUp, { runStepId: stepId, result: { urls: [] } });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    // Not offered by this step yet, so it fails; the reply was read as a pause, not an answer.
    expect((await state()).agent.error).toContain("trim_video");
  });

  test("waits as long as its tool takes: the stuck check leaves it alone", async () => {
    vi.useFakeTimers();
    const { t, stepId } = await pausedRun();
    const later = Date.now() + 3 * STUCK_AFTER_MS;
    const stuck = await t.run(async (ctx) => isStuck(ctx, (await ctx.db.get(stepId))!, later));
    expect(stuck).toBe(false);
  });

  test("fails plainly when the agent server no longer has the run", async () => {
    vi.useFakeTimers();
    const { t, state, stepId } = await pausedRun();
    await t.run(async (ctx) => {
      const team = (await ctx.db.get(stepId))!.organizationId;
      const settings = await ctx.db
        .query("teamSettings")
        .withIndex("by_organization", (q) => q.eq("organizationId", team))
        .first();
      await ctx.db.patch(settings!._id, { stepRetries: 0 } as never);
    });
    agentReplies([{ status: 502, body: { error: "The model did not answer." } }]);
    await t.mutation(internal.agentStep.pickUp, { runStepId: stepId, result: {} });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const { agent } = await state();
    expect(agent.status).toBe("failed");
    expect(agent.error).toBe("The agent did not answer.");
  });

  test("a stopped run is not picked up", async () => {
    vi.useFakeTimers();
    const { t, state, stepId } = await pausedRun();
    const asked = agentReplies([{ body: { answer: { text: "x" } } }]);
    await t.run(async (ctx) => {
      await ctx.db.patch((await ctx.db.get(stepId))!.runId, { status: "cancelled" });
    });
    await t.mutation(internal.agentStep.pickUp, { runStepId: stepId, result: {} });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked).toHaveLength(0);
    expect((await state()).agent.stage).toBe("paused");
  });
});

/** The team's toolkit, so tool calls can queue jobs. */
async function connectToolkit(t: ReturnType<typeof backend>) {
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

const TRIM = {
  type: "step:video-trim",
  name: "trim_video",
  whenToUse: "When the clip is too long.",
  fixed: { start: "00:00:00" },
  decides: ["end"],
  maxUses: 1,
};

describe("Agent step tools", () => {
  test("the agent is told its tools, and a tool call runs as a job and picks the agent up", async () => {
    vi.useFakeTimers();
    const asked = agentReplies([
      {
        body: {
          paused: {
            ...PAUSED,
            input: { file: "interview cut.mp4", end: "00:00:30", start: "00:09:00" },
          },
        },
      },
      { body: { answer: { picked: ["trimmed.mp4"], why: "Short enough." } } },
    ]);
    const { t, start, state } = await setUp({
      prompt: "Trim it if it runs long.",
      answer: "pick-files",
      tools: [TRIM],
    });
    await connectToolkit(t);
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const tools = asked[0].body.tools as { name: string; inputs: { name: string }[] }[];
    expect(tools.map((tool) => tool.name)).toEqual(["trim_video"]);
    expect(tools[0].inputs.map((input) => input.name)).toEqual(["file", "end"]);

    const paused = await state();
    expect(paused.agent.stage).toBe("paused");
    expect(paused.agent.toolUses).toEqual({ trim_video: 1 });
    const job = await t.run(async (ctx) => (await ctx.db.get(paused.agent.jobIds.at(-1)!))!);
    expect(job.stepId).toBe("video-trim");
    // The person's fixed start wins over the one the agent sent.
    expect(job.input).toMatchObject({ start: "00:00:00", end: "00:00:30", video_url: CLIP });

    await t.mutation(internal.jobs.finish, {
      jobId: job._id,
      ok: true,
      result: "https://files.example/out/trimmed.mp4",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(asked.at(-1)!.url).toBe(`${AGENT_URL}/takewon/agent-step/resume`);
    expect(asked.at(-1)!.body.resume).toMatchObject({
      result: { files: ["trimmed.mp4"], result: "https://files.example/out/trimmed.mp4" },
    });
    const { agent, after, run } = await state();
    expect(agent.status).toBe("done");
    // It hands on the file the tool made, which it picked.
    expect(agent.outputs).toEqual(["https://files.example/out/trimmed.mp4"]);
    expect(after.outputs).toEqual(["https://files.example/out/trimmed.mp4"]);
    expect(run.status).toBe("done");
  });

  test("a failed tool job is told to the agent, which carries on", async () => {
    vi.useFakeTimers();
    const asked = agentReplies([
      { body: { paused: { ...PAUSED, input: { file: "interview cut.mp4", end: "1" } } } },
      { body: { answer: { text: "Could not trim it." } } },
    ]);
    const { t, start, state } = await setUp({ prompt: "Trim it.", tools: [TRIM] });
    await connectToolkit(t);
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const jobId = (await state()).agent.jobIds.at(-1)!;
    await t.mutation(internal.jobs.finish, {
      jobId,
      ok: false,
      error: "FFmpeg gave up.",
      permanent: true,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked.at(-1)!.body.resume).toMatchObject({
      result: { error: expect.stringContaining("trim_video failed") },
    });
    expect((await state()).agent.answer).toEqual({ text: "Could not trim it." });
  });

  test("a wrong file name or a tool used up is told back to the agent without a job", async () => {
    vi.useFakeTimers();
    const asked = agentReplies([
      { body: { paused: { ...PAUSED, input: { file: "other.mp4" } } } },
      { body: { answer: { text: "Done." } } },
    ]);
    const { t, start, state } = await setUp({ prompt: "Trim it.", tools: [TRIM] });
    await connectToolkit(t);
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked[1].body.resume).toMatchObject({
      result: { error: "Name one file by its exact name. The files are: interview cut.mp4." },
    });
    const { agent } = await state();
    expect(agent.jobIds).toEqual([]);
    expect(agent.status).toBe("done");

    // Used once already, with one use allowed: told no, at once.
    const used = await setUp({ prompt: "Trim it.", tools: [TRIM] });
    const again = agentReplies([
      { body: { paused: { ...PAUSED, input: { file: "interview cut.mp4" } } } },
      { body: { answer: { text: "Done." } } },
    ]);
    await connectToolkit(used.t);
    await used.start();
    await used.t.run(async (ctx) => {
      const step = (await ctx.db.query("runSteps").collect()).find(
        (one) => one.nodeId === "agent",
      )!;
      await ctx.db.patch(step._id, { toolUses: { trim_video: 1 } });
    });
    await used.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(again[1].body.resume).toMatchObject({
      result: { error: expect.stringContaining("the most this step allows") },
    });
  });

  /** A run whose agent asked to use a tool that asks a person first. */
  async function asking(answer: unknown = { text: "Done." }) {
    vi.useFakeTimers();
    const asked = agentReplies([
      { body: { paused: { ...PAUSED, input: { file: "interview cut.mp4", end: "00:00:30" } } } },
      { body: { answer } },
    ]);
    const set = await setUp({ prompt: "Trim it.", tools: [{ ...TRIM, askFirst: true }] });
    await connectToolkit(set.t);
    await set.start();
    await set.t.finishAllScheduledFunctions(vi.runAllTimers);
    return { ...set, asked };
  }

  test("a tool that asks first waits for a person and tells the team", async () => {
    const { t, state, asked } = await asking();
    const { agent, run } = await state();
    expect(agent.status).toBe("waiting_approval");
    expect(agent.jobIds).toEqual([]);
    expect(run.status).toBe("waiting");
    expect(asked).toHaveLength(1);
    const alerts = await t.run((ctx) => ctx.db.query("alerts").collect());
    expect(alerts.map((one) => [one.kind, one.message])).toEqual([
      [
        "approval_waiting",
        "The agent wants to use trim_video on interview cut.mp4. It chose end: 00:00:30. It waits until someone approves or says no.",
      ],
    ]);
    // Waiting on a person, not stuck.
    const later = Date.now() + 3 * STUCK_AFTER_MS;
    expect(await t.run(async (ctx) => isStuck(ctx, (await ctx.db.get(agent._id))!, later))).toBe(
      false,
    );
  });

  test("the run page and the team's approvals show what the agent wants to do", async () => {
    const { state, maya } = await asking();
    const { run, agent } = await state();
    const page = await maya.as.query(api.runs.get, { runId: run._id });
    const shown = page!.steps.find((one) => one._id === agent._id)!;
    expect(shown.approval).toMatchObject({ mayDecide: true, asked: [] });
    expect(shown.toolAsk).toMatchObject({ tool: "trim_video", files: ["interview cut.mp4"] });
    expect(shown.toolAsk!.settings.find((one) => one.name === "end")).toMatchObject({
      value: "00:00:30",
      mayChange: true,
    });
    const waiting = await maya.as.query(api.runs.waitingApprovals, {
      organizationId: run.organizationId,
    });
    expect(waiting.map((one) => one.toolAsk?.tool)).toEqual(["trim_video"]);
  });

  test("approved with a change: the job runs with the person's setting, once", async () => {
    const { t, state, maya } = await asking();
    const { agent } = await state();
    const as = maya.as;
    await as.mutation(api.runs.decide, {
      runStepId: agent._id,
      approved: true,
      edits: { end: "00:00:20", start: "00:05:00" },
    });
    const after = (await state()).agent;
    expect(after.status).toBe("running");
    expect(after.stage).toBe("paused");
    expect(after.decidedBy).toBe(maya.id);
    expect(after.toolUses).toEqual({ trim_video: 1 });
    const job = await t.run(async (ctx) => (await ctx.db.get(after.jobIds.at(-1)!))!);
    // Only what the agent decides can change: the fixed start stays.
    expect(job.input).toMatchObject({ start: "00:00:00", end: "00:00:20", video_url: CLIP });
    // The first answer decides.
    await expect(
      as.mutation(api.runs.decide, { runStepId: agent._id, approved: false }),
    ).rejects.toThrow("Someone has already decided this.");
  });

  test("declined: the agent carries on without the tool", async () => {
    const { t, state, maya, asked } = await asking({ text: "Left it as it was." });
    const { agent } = await state();
    const as = maya.as;
    await as.mutation(api.runs.decide, {
      runStepId: agent._id,
      approved: false,
      reason: "Keep the whole answer.",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked.at(-1)!.body.resume).toMatchObject({
      result: {
        error:
          "A person said no to using trim_video. They said: Keep the whole answer. Finish the job without it.",
      },
    });
    const done = await state();
    expect(done.agent.jobIds).toEqual([]);
    expect(done.agent.answer).toEqual({ text: "Left it as it was." });
    expect(done.run.status).toBe("done");
  });

  test("chat apps show what the agent chose and can change it before approving", async () => {
    const { t, state, maya } = await asking();
    const { agent } = await state();
    const [alert] = await t.run((ctx) => ctx.db.query("alerts").collect());
    const planned = await t.query(internal.chatAlerts.plan, { alertId: alert._id });
    expect(planned!.alert).toMatchObject({
      lines: [
        "The agent wants to use Trim video on interview cut.mp4.",
        "Start: 00:00:00",
        "End: 00:00:30",
      ],
      actions: [
        { id: "approve", label: "Approve" },
        { id: "send_back", label: "Say No" },
      ],
      toolAsk: { tool: "trim_video" },
    });
    // A value of the wrong kind decides nothing.
    const bad = await t.mutation(internal.chatAlerts.decideFromChat, {
      runStepId: agent._id,
      userId: maya.id,
      decision: "approve",
      app: "slack",
      reply: "Start: 00:00:05",
    });
    expect(bad).toEqual({ ok: false, message: "Start is set on the step and can't be changed." });
    expect((await state()).agent.status).toBe("waiting_approval");

    const answer = await t.mutation(internal.chatAlerts.decideFromChat, {
      runStepId: agent._id,
      userId: maya.id,
      decision: "approve",
      app: "slack",
      values: { end: "00:00:20", start: "00:05:00" },
    });
    expect(answer).toEqual({ ok: true, message: "Approved with your changes." });
    const after = (await state()).agent;
    expect(after.toolDecided).toBe("approved");
    const job = await t.run(async (ctx) => (await ctx.db.get(after.jobIds.at(-1)!))!);
    expect(job.input).toMatchObject({ start: "00:00:00", end: "00:00:20" });
  });

  test("a reply in a chat app can say no and why", async () => {
    const { t, state, maya, asked } = await asking({ text: "Left it as it was." });
    const { agent } = await state();
    const answer = await t.mutation(internal.chatAlerts.decideFromChat, {
      runStepId: agent._id,
      userId: maya.id,
      decision: "approve",
      app: "telegram",
      reply: "No, the ending matters.",
    });
    expect(answer).toEqual({ ok: true, message: "Declined." });
    expect((await state()).agent.toolDecided).toBe("declined");
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked.at(-1)!.body.resume).toMatchObject({
      result: {
        error:
          "A person said no to using trim_video. They said: the ending matters. Finish the job without it.",
      },
    });
    // Chat messages about it then say it was declined, and by whom.
    await t.run(async (ctx) => {
      const [alert] = await ctx.db.query("alerts").collect();
      await ctx.db.insert("chatAlertMessages", {
        organizationId: agent.organizationId,
        alertId: alert._id,
        runStepId: agent._id,
        app: "telegram",
        ref: "chat:1",
        text: "Waiting",
      });
    });
    const found = await t.query(internal.chatAlerts.toSettle, { runStepId: agent._id });
    expect(found?.outcome).toBe("Declined by Maya Ortiz.");
  });

  test("a step whose tools are set up wrong does not start", async () => {
    vi.useFakeTimers();
    const asked = agentReplies([{ body: { answer: { text: "x" } } }]);
    const { t, start, state } = await setUp({
      prompt: "Trim it.",
      tools: [{ ...TRIM, whenToUse: "" }],
    });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked).toHaveLength(0);
    expect((await state()).agent.error).toBe('Say when the agent should use "trim_video".');
  });
});

describe("testing an Agent step", () => {
  const UPLOAD = {
    type: "step:storage-upload-s3",
    name: "upload_to_s3",
    whenToUse: "When the clip is ready to keep.",
    fixed: {},
    decides: ["filename"],
    maxUses: 2,
  };
  const TRIM = {
    type: "step:video-trim",
    name: "trim_video",
    whenToUse: "When the clip is too long.",
    fixed: { start: "00:00:00" },
    decides: ["end"],
    maxUses: 1,
  };

  /** Starts the automation and marks its run as a test of the Agent step before it works. */
  async function testRun(tool: Record<string, unknown>, input: Record<string, unknown>) {
    vi.useFakeTimers();
    const asked = agentReplies([
      { body: { paused: { ...PAUSED, tool: tool.name, input } } },
      { body: { answer: { text: "Kept it." } } },
    ]);
    const set = await setUp({ prompt: "Keep the clip.", tools: [tool] });
    await connectToolkit(set.t);
    await set.start();
    const { run } = await set.state();
    await set.t.run((ctx) => ctx.db.patch(run._id, { test: "agent" }));
    await set.t.finishAllScheduledFunctions(vi.runAllTimers);
    return { ...set, asked };
  }

  test("a tool that sends files out does not run; the test shows what it would have sent", async () => {
    const { t, state, asked } = await testRun(UPLOAD, {
      file: "interview cut.mp4",
      filename: "keep.mp4",
    });
    const { agent } = await state();
    expect(agent.status).toBe("done");
    expect(agent.jobIds).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("jobs").collect())).toEqual([]);
    expect(agent.toolUses).toEqual({ upload_to_s3: 1 });
    expect(agent.wouldSend).toEqual([
      { tool: "upload_to_s3", input: { file: "interview cut.mp4", filename: "keep.mp4" } },
    ]);
    // The agent is told it was a test and carries on.
    expect(asked.at(-1)!.body.resume).toMatchObject({
      result: { test: expect.stringContaining("nothing was sent") },
    });
    expect(agent.answer).toEqual({ text: "Kept it." });
  });

  test("a tool that asks first runs without asking anyone", async () => {
    const { t, state } = await testRun(
      { ...TRIM, askFirst: true },
      { file: "interview cut.mp4", end: "00:00:30" },
    );
    const { agent } = await state();
    expect(agent.status).toBe("running");
    expect(agent.jobIds).toHaveLength(1);
    expect(await t.run((ctx) => ctx.db.query("alerts").collect())).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("jobs").collect())).toMatchObject([
      { stepId: "video-trim" },
    ]);
  });

  test("outside a test the same upload runs as a job", async () => {
    vi.useFakeTimers();
    agentReplies([
      {
        body: { paused: { ...PAUSED, tool: "upload_to_s3", input: { file: "interview cut.mp4" } } },
      },
    ]);
    const { t, start, state } = await setUp({ prompt: "Keep the clip.", tools: [UPLOAD] });
    await connectToolkit(t);
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const { agent } = await state();
    expect(agent.wouldSend).toBeUndefined();
    expect(await t.run((ctx) => ctx.db.query("jobs").collect())).toMatchObject([
      { stepId: "storage-upload-s3" },
    ]);
  });

  test("Test This Step takes an Agent step and the run page shows its answer", async () => {
    vi.useFakeTimers();
    agentAnswers({ text: "A short post." });
    const { t, maya, automationId } = await setUp({ prompt: "Write a post." });
    const runId = await maya.as.mutation(api.automationTries.testStep, {
      automationId,
      node: {
        id: "agent",
        kind: "agent",
        input: { prompt: "Write a post." },
        position: { x: 0, y: 0 },
      },
      fileUrl: CLIP,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const shown = await maya.as.query(api.runs.get, { runId });
    expect(shown?.steps.map((step) => [step.nodeId, step.status, step.answer])).toEqual([
      ["agent", "done", { text: "A short post." }],
    ]);
  });
});

describe("testing a step from a past run", () => {
  const edited: Node = {
    id: "after",
    kind: "agent",
    label: "Shorten it",
    input: { prompt: "Make it tighter: {{steps.agent.result.text}}" },
    position: { x: 220, y: 0 },
  };

  test("the step reads what the past run made before it, and nothing before it runs again", async () => {
    vi.useFakeTimers();
    const asked = agentAnswers({ text: "A long post about pricing." });
    const { t, start, state, maya, automationId } = await setUp({ prompt: "Write a post." }, true, {
      prompt: "Shorten this: {{steps.agent.result.text}}",
    });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const past = (await state()).run;

    const offered = await maya.as.query(api.runs.reachedStep, { automationId, nodeId: "after" });
    expect(offered.map((one) => [one.runId, one.startedWith])).toEqual([
      [past._id, "interview cut.mp4"],
    ]);

    const runId = await maya.as.mutation(api.automationTries.testStepFromRun, {
      automationId,
      node: edited,
      runId: past._id,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    // Only the tested step asked the agent, with the past run's answer filled in.
    expect(asked).toHaveLength(3);
    expect(asked[2].body.prompt).toBe("Make it tighter: A long post about pricing.");
    const shown = await maya.as.query(api.runs.get, { runId });
    expect(shown?.testNode).toBe("after");
    expect(shown?.testFrom).toBe(past._id);
    expect(shown?.status).toBe("done");
    const byNode = Object.fromEntries(shown!.steps.map((step) => [step.nodeId, step]));
    expect(byNode.agent.answer).toEqual({ text: "A long post about pricing." });
    expect(byNode.after.status).toBe("done");
    // The copied step's spend stays with the run that spent it.
    const copied = await t.run(async (ctx) =>
      (
        await ctx.db
          .query("runSteps")
          .withIndex("by_run", (q) => q.eq("runId", runId))
          .collect()
      ).find((step) => step.nodeId === "agent"),
    );
    expect(copied?.aiSpent).toBeUndefined();
    // The test itself is offered too, newest first, named as a test.
    const again = await maya.as.query(api.runs.reachedStep, { automationId, nodeId: "after" });
    expect(again.map((one) => [one.runId, one.testOf])).toEqual([
      [runId, "Shorten it"],
      [past._id, null],
    ]);
  });

  test("testing it again keeps the past run's steps and asks only the tested step", async () => {
    vi.useFakeTimers();
    const asked = agentAnswers({ text: "A long post about pricing." });
    const { t, start, state, maya, automationId } = await setUp({ prompt: "Write a post." }, true, {
      prompt: "Shorten this: {{steps.agent.result.text}}",
    });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const runId = await maya.as.mutation(api.automationTries.testStepFromRun, {
      automationId,
      node: edited,
      runId: (await state()).run._id,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const againId = await maya.as.mutation(api.runs.runAgain, { runId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked).toHaveLength(4);
    expect(asked[3].body.prompt).toBe("Make it tighter: A long post about pricing.");
    const shown = await maya.as.query(api.runs.get, { runId: againId });
    expect(shown?.status).toBe("done");
    expect(shown?.testFrom).not.toBeNull();
  });

  test("refuses a run that did not finish the steps before it, and a step with none", async () => {
    vi.useFakeTimers();
    agentAnswers({ error: "no" }, 500);
    const { t, start, state, maya, automationId } = await setUp({ prompt: "Write a post." }, true, {
      prompt: "Shorten this: {{steps.agent.result.text}}",
    });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const past = (await state()).run;
    expect(past.status).toBe("failed");
    expect(await maya.as.query(api.runs.reachedStep, { automationId, nodeId: "after" })).toEqual(
      [],
    );
    await expect(
      maya.as.mutation(api.automationTries.testStepFromRun, {
        automationId,
        node: edited,
        runId: past._id,
      }),
    ).rejects.toThrow("That run did not finish the steps before this one.");
    await expect(
      maya.as.mutation(api.automationTries.testStepFromRun, {
        automationId,
        node: { id: "agent", kind: "agent", input: { prompt: "x" }, position: { x: 0, y: 0 } },
        runId: past._id,
      }),
    ).rejects.toThrow("No step comes before this one.");
  });

  test("only someone on the team can test from the team's runs", async () => {
    vi.useFakeTimers();
    agentAnswers({ text: "A post." });
    const { t, start, state, automationId } = await setUp({ prompt: "Write a post." }, true, {
      prompt: "Shorten this: {{steps.agent.result.text}}",
    });
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const other = await addPerson(t, "Lee Park", [await addTeam(t, "Other Team")]);
    await expect(
      other.as.mutation(api.automationTries.testStepFromRun, {
        automationId,
        node: edited,
        runId: (await state()).run._id,
      }),
    ).rejects.toThrow();
    expect(await other.as.query(api.runs.reachedStep, { automationId, nodeId: "after" })).toEqual(
      [],
    );
  });
});

describe("keeping an Agent step's test answer", () => {
  test("Insert data keeps each step's newest answer, from a test too, until a run gets that far", async () => {
    vi.useFakeTimers();
    agentAnswers({ error: "no" }, 500);
    const { t, start, maya, automationId } = await setUp({ prompt: "Write a post." }, true, {
      prompt: "Shorten this: {{steps.agent.result.text}}",
    });
    agentAnswers({ text: "A tested post." });
    await maya.as.mutation(api.automationTries.testStep, {
      automationId,
      node: {
        id: "agent",
        kind: "agent",
        input: { prompt: "Write a post." },
        position: { x: 0, y: 0 },
      },
      fileUrl: CLIP,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    // A later run that fails at the Agent step leaves the tested answer in place.
    agentAnswers({ error: "no" }, 500);
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const last = await maya.as.query(api.insertData.lastRun, { automationId });
    expect(last?.trigger).toMatchObject({ "body.title": "Episode 4" });
    expect(last?.steps.agent).toEqual({
      urls: "1 file",
      "result.text": "A tested post.",
      "answer.text": "A tested post.",
    });
  });

  test("the next step can be tested with the answer the Agent step gave in its test", async () => {
    vi.useFakeTimers();
    const asked = agentAnswers({ text: "A tested post." });
    const { t, maya, automationId } = await setUp({ prompt: "Write a post." }, true, {
      prompt: "Shorten this: {{steps.agent.result.text}}",
    });
    const tested = await maya.as.mutation(api.automationTries.testStep, {
      automationId,
      node: {
        id: "agent",
        kind: "agent",
        input: { prompt: "Write a post." },
        position: { x: 0, y: 0 },
      },
      fileUrl: CLIP,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const offered = await maya.as.query(api.runs.reachedStep, { automationId, nodeId: "after" });
    expect(offered.map((one) => [one.runId, one.testOf])).toEqual([[tested, "Agent"]]);
    const runId = await maya.as.mutation(api.automationTries.testStepFromRun, {
      automationId,
      node: {
        id: "after",
        kind: "agent",
        input: { prompt: "Shorten this: {{steps.agent.result.text}}" },
        position: { x: 220, y: 0 },
      },
      runId: tested,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked).toHaveLength(2);
    expect(asked[1].body.prompt).toBe("Shorten this: A tested post.");
    expect((await maya.as.query(api.runs.get, { runId }))?.status).toBe("done");
  });
});

const CLIPS = [1, 2, 3, 4].map((n) => `https://files.example/in/part%20${n}.mp4`);

/** Answers each file on its own; the files in `failing` get no answer. */
function answersPerFile(failing: string[] = []) {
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

describe("an Agent step once per file or once for all", () => {
  async function fileSteps(t: ReturnType<typeof backend>) {
    return t.run(async (ctx) =>
      (await ctx.db.query("runSteps").collect()).filter((step) => step.parentStepId),
    );
  }

  test("once per file asks about each file on its own, three at a time", async () => {
    vi.useFakeTimers();
    const asked = answersPerFile();
    const { t, start, state } = await setUp({ prompt: "Describe it." });
    await start({ files: CLIPS });

    // Before any answer: three files are being worked on and the fourth waits its turn.
    const early = await fileSteps(t);
    expect(early.map((step) => step.status).sort()).toEqual([
      "pending",
      "running",
      "running",
      "running",
    ]);
    expect((await state()).agent.stage).toBe("files");

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked).toHaveLength(4);
    expect(asked.every((urls) => urls.length === 1)).toBe(true);
    expect(asked.flat().sort()).toEqual([...CLIPS].sort());

    const { run, agent, after } = await state();
    expect(agent.status).toBe("done");
    expect(agent.outputs.sort()).toEqual([...CLIPS].sort());
    expect(agent.answer).toEqual({
      files: CLIPS.map((_, n) => ({ file: `part ${n + 1}.mp4`, text: "About 1 file(s)." })),
    });
    expect(after.outputs.sort()).toEqual([...CLIPS].sort());
    expect(run.status).toBe("done");
  });

  test("a file that fails leaves the others going on", async () => {
    vi.useFakeTimers();
    answersPerFile([CLIPS[1]]);
    const { t, start, state } = await setUp({ prompt: "Describe it." });
    await start({ files: CLIPS.slice(0, 3) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const { run, agent, after } = await state();
    expect(agent.status).toBe("done");
    expect(agent.outputs.sort()).toEqual([CLIPS[0], CLIPS[2]].sort());
    expect(after.outputs.sort()).toEqual([CLIPS[0], CLIPS[2]].sort());
    expect(run.status).toBe("done");
    const files = await fileSteps(t);
    expect(files.find((step) => step.agentFile === CLIPS[1])?.status).toBe("failed");
  });

  test("fails only when no file worked", async () => {
    vi.useFakeTimers();
    answersPerFile(CLIPS.slice(0, 2));
    const { t, start, state } = await setUp({ prompt: "Describe it." });
    await start({ files: CLIPS.slice(0, 2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const { run, agent, after } = await state();
    expect(agent.status).toBe("failed");
    expect(agent.error).toBe("None of the 2 files worked. The first: The agent did not answer.");
    expect(after.status).toBe("skipped");
    expect(run.status).toBe("failed");
  });

  test("once for all asks once, about every file", async () => {
    vi.useFakeTimers();
    const asked = answersPerFile();
    const { t, start, state } = await setUp({ prompt: "Describe them.", files: "all" });
    await start({ files: CLIPS });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(asked).toEqual([CLIPS]);
    expect(await fileSteps(t)).toHaveLength(0);
    const { agent } = await state();
    expect(agent.answer).toEqual({ text: "About 4 file(s)." });
    expect(agent.outputs).toEqual(CLIPS);
  });

  test("counts what every file spent against the run", async () => {
    vi.useFakeTimers();
    answersPerFile();
    const { t, start, state } = await setUp({ prompt: "Describe it." });
    await start({ files: CLIPS.slice(0, 2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const files = await fileSteps(t);
    const each = files.map((step) => step.aiSpent ?? 0);
    expect(each.every((spent) => spent > 0)).toBe(true);
    const { run, agent } = await state();
    expect(agent.aiSpent).toBe(each[0] + each[1]);
    expect(run.aiSpent).toBe(each[0] + each[1]);
  });

  test("an Agent step waiting on its files is not stuck", async () => {
    vi.useFakeTimers();
    answersPerFile();
    const { t, start, state } = await setUp({ prompt: "Describe it." });
    await start({ files: CLIPS.slice(0, 2) });
    const { agent } = await state();
    const later = Date.now() + 3 * STUCK_AFTER_MS;
    expect(await t.run((ctx) => isStuck(ctx, agent, later))).toBe(false);
  });
});

describe("the run page for an Agent step once per file", () => {
  test("shows each file with its answer, and a file waiting on a person", async () => {
    vi.useFakeTimers();
    agentReplies([
      { body: { paused: { ...PAUSED, input: { file: "part 1.mp4", end: "00:00:30" } } } },
      { body: { answer: { text: "Fine as it is." } } },
      { body: { answer: { text: "Left it whole." } } },
    ]);
    const { t, start, state, maya } = await setUp({
      prompt: "Trim it.",
      tools: [{ ...TRIM, askFirst: true }],
    });
    await connectToolkit(t);
    await start({ files: CLIPS.slice(0, 2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const { run, agent } = await state();
    expect(run.status).toBe("waiting");
    const page = await maya.as.query(api.runs.get, { runId: run._id });
    // The run page lists the Agent step once, with its files under it.
    expect(page!.steps.map((one) => one.nodeId)).toEqual(["agent", "after"]);
    const files = page!.steps.find((one) => one._id === agent._id)!.files!;
    expect(files.map((one) => [one.file, one.status])).toEqual([
      ["part 1.mp4", "waiting_approval"],
      ["part 2.mp4", "done"],
    ]);
    expect(files[0].toolAsk).toMatchObject({ tool: "trim_video" });
    expect(files[0].approval).toMatchObject({ mayDecide: true });
    expect(files[1].answer).toEqual({ text: "Fine as it is." });
    expect(files[1].approval).toBeNull();
    const waiting = await maya.as.query(api.runs.waitingApprovals, {
      organizationId: run.organizationId,
    });
    expect(waiting.map((one) => one.runStepId)).toEqual([files[0]._id]);

    // Saying no from the run page lets that file's agent carry on.
    await maya.as.mutation(api.runs.decide, {
      runStepId: files[0]._id,
      approved: false,
      reason: "Keep it whole.",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const done = await maya.as.query(api.runs.get, { runId: run._id });
    const after = done!.steps.find((one) => one._id === agent._id)!;
    expect(after.status).toBe("done");
    expect(after.files!.map((one) => one.answer)).toEqual([
      { text: "Left it whole." },
      { text: "Fine as it is." },
    ]);
    expect(done!.status).toBe("done");
  });

  test("a step set to once for all has no files list", async () => {
    vi.useFakeTimers();
    answersPerFile();
    const { t, start, state, maya } = await setUp({ prompt: "Describe them.", files: "all" });
    await start({ files: CLIPS.slice(0, 2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const { run } = await state();
    const page = await maya.as.query(api.runs.get, { runId: run._id });
    expect(page!.steps.find((one) => one.nodeId === "agent")!.files).toBeNull();
  });
});

describe("later steps reading an Agent step's answer for each file", () => {
  /** Answers each file with its own name, and keeps every prompt with its files. */
  function answersByName() {
    const asked: { prompt: string; urls: string[] }[] = [];
    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        prompt: string;
        context: { files: { url: string; name: string }[] };
      };
      asked.push({ prompt: body.prompt, urls: body.context.files.map((file) => file.url) });
      return Response.json({
        answer: { text: `About ${body.context.files.map((file) => file.name).join(", ")}` },
        model: "anthropic/claude-haiku-5-5",
        usage: { inputTokens: 900, outputTokens: 40 },
      });
    });
    return asked;
  }

  test("a step after once per file reads the answer about its own file", async () => {
    vi.useFakeTimers();
    const asked = answersByName();
    const { t, start, state, maya, automationId } = await setUp({ prompt: "Describe it." }, true, {
      prompt: "Shorten this: {{steps.agent.answer.text}}",
    });
    await start({ files: CLIPS.slice(0, 2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const later = asked.filter((one) => one.prompt.startsWith("Shorten"));
    expect(later.map((one) => [one.urls, one.prompt]).sort()).toEqual([
      [[CLIPS[0]], "Shorten this: About part 1.mp4"],
      [[CLIPS[1]], "Shorten this: About part 2.mp4"],
    ]);
    expect((await state()).run.status).toBe("done");
    const last = await maya.as.query(api.insertData.lastRun, { automationId });
    expect(last?.steps.agent).toMatchObject({
      "result.files": "2 items",
      "answer.text": "About part 1.mp4",
    });
  });

  test("a step after once for all reads the one answer", async () => {
    vi.useFakeTimers();
    const asked = answersByName();
    const { t, start } = await setUp({ prompt: "Describe them.", files: "all" }, true, {
      prompt: "Shorten this: {{steps.agent.answer.text}}",
      files: "all",
    });
    await start({ files: CLIPS.slice(0, 2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked.map((one) => one.prompt)).toEqual([
      "Describe them.",
      "Shorten this: About part 1.mp4, part 2.mp4",
    ]);
  });

  test("a file made later from an answered file reads that file's answer", async () => {
    vi.useFakeTimers();
    answersByName();
    const { t, start, state } = await setUp({ prompt: "Describe it." });
    await start({ files: CLIPS.slice(0, 2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const { run, agent, after } = await state();
    const captioned = "https://files.example/out/part%201%20captioned.mp4";
    const joined = "https://files.example/out/both.mp4";
    const steps = await t.run(async (ctx) => {
      // Trim made a captioned copy of the first clip, and one video of both.
      await ctx.db.patch(after._id, {
        items: [
          { url: captioned, from: CLIPS[0], source: CLIPS[0], kind: "video" },
          { url: joined, from: null, source: null, kind: "video" },
        ],
      });
      const byNode = new Map([
        ["agent", agent],
        ["after", (await ctx.db.get(after._id))!],
      ]);
      return templateSteps(ctx, run, run.nodes[1] as never, byNode);
    });
    expect(steps.agent.answers).toEqual({
      [CLIPS[0]]: { text: "About part 1.mp4" },
      [CLIPS[1]]: { text: "About part 2.mp4" },
      [captioned]: { text: "About part 1.mp4" },
    });
    expect(steps.agent.answer).toBeUndefined();
  });
});

describe("what an Agent step keeps of a run", () => {
  const TRACE = "4bf92f3577b34da6a3ce929d0e0e4736";

  test("a tool used and an answer: each call and the tool, with versions and the trace", async () => {
    vi.useFakeTimers();
    const asked = agentReplies([
      {
        body: {
          paused: { ...PAUSED, input: { file: "interview cut.mp4", end: "00:00:30" } },
          rounds: 2,
          traceId: TRACE,
        },
      },
      { body: { answer: { text: "Trimmed." }, rounds: 1, traceId: TRACE } },
    ]);
    const { t, start, state, automationId } = await setUp({ prompt: "Trim it.", tools: [TRIM] });
    await t.run(async (ctx) => {
      const automation = (await ctx.db.get(automationId))!;
      await ctx.db.insert("automationVersions", {
        automationId,
        organizationId: automation.organizationId,
        number: 3,
        name: automation.name,
        trigger: automation.trigger,
        nodes: automation.nodes,
        edges: automation.edges,
        source: "saved",
        byId: automation.createdBy,
        byName: "Maya Ortiz",
      });
    });
    await connectToolkit(t);
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const jobId = (await state()).agent.jobIds.at(-1)!;
    await t.mutation(internal.jobs.finish, {
      jobId,
      ok: true,
      result: "https://files.example/out/trimmed.mp4",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    // The first call names the run and step; the one after the pause keeps the same trace.
    expect(asked[0].body.trace).toEqual({ run: expect.any(String), step: expect.any(String) });
    expect(asked[1].body.trace).toMatchObject({ traceId: TRACE });
    const { agent, run } = await state();
    expect(asked[0].body.trace).toEqual({ run: run._id, step: agent._id });
    expect(agent.status).toBe("done");
    expect(agent.agentTraceId).toBe(TRACE);
    expect(agent.agentRan).toEqual({
      teamVersion: null,
      automationVersion: 3,
      model: "anthropic/claude-haiku-5-5",
    });
    expect(agent.agentLog?.map((entry) => [entry.kind, entry.outcome])).toEqual([
      ["asked", "paused"],
      ["tool", "done"],
      ["asked", "answered"],
    ]);
    const [first, tool, last] = agent.agentLog!;
    expect(first).toMatchObject({ rounds: 2, model: "anthropic/claude-haiku-5-5" });
    expect(first.kind === "asked" && first.spent).toBeGreaterThan(0);
    expect(tool).toMatchObject({ tool: "trim_video", jobIds: [jobId] });
    expect(last).toMatchObject({ rounds: 1 });
    expect(agent.agentLog!.every((entry) => entry.ms >= 0)).toBe(true);

    // The run page gets the history with each tool's jobs and what they made. (The timers
    // ran the clock past the first sign-in's expiry, so someone signs in now.)
    const viewer = await addPerson(t, "Ana Lee", [run.organizationId]);
    const page = await viewer.as.query(api.runs.get, { runId: run._id });
    const shown = page!.steps.find((one) => one._id === agent._id)!;
    expect(shown.agentRan).toEqual(agent.agentRan);
    expect(shown.agentTraceId).toBe(TRACE);
    expect(shown.agentLog?.[1]).toMatchObject({
      kind: "tool",
      jobs: [{ _id: jobId, status: "done", outputs: ["https://files.example/out/trimmed.mp4"] }],
    });
  });

  test("a tool told no without a job, and a failed call", async () => {
    vi.useFakeTimers();
    agentReplies([
      { body: { paused: { ...PAUSED, input: { file: "other.mp4" } } } },
      { status: 400, body: { error: "no" } },
    ]);
    const { t, start, state } = await setUp({ prompt: "Trim it.", tools: [TRIM] });
    await connectToolkit(t);
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const { agent } = await state();
    expect(agent.status).toBe("failed");
    expect(agent.agentLog).toEqual([
      expect.objectContaining({ kind: "asked", outcome: "paused" }),
      expect.objectContaining({
        kind: "tool",
        outcome: "failed",
        jobIds: [],
        error: "Name one file by its exact name. The files are: interview cut.mp4.",
      }),
      expect.objectContaining({
        kind: "asked",
        outcome: "failed",
        error: "The agent did not answer.",
      }),
    ]);
    expect(agent.agentTraceId).toBeUndefined();
  });

  test("a step waiting on a person keeps its call, and the tool once someone decides", async () => {
    vi.useFakeTimers();
    agentReplies([
      { body: { paused: { ...PAUSED, input: { file: "interview cut.mp4", end: "1" } } } },
      { body: { answer: { text: "Left it." } } },
    ]);
    const { t, start, state, maya } = await setUp({
      prompt: "Trim it.",
      tools: [{ ...TRIM, askFirst: true }],
    });
    await connectToolkit(t);
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const waiting = await state();
    expect(waiting.agent.status).toBe("waiting_approval");
    expect(waiting.agent.agentLog?.map((entry) => entry.kind)).toEqual(["asked"]);

    await maya.as.mutation(api.runs.decide, {
      runStepId: waiting.agent._id,
      approved: false,
      reason: "Keep it whole.",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const { agent } = await state();
    expect(agent.agentLog?.[1]).toMatchObject({
      kind: "tool",
      outcome: "failed",
      decided: "declined",
      error: expect.stringContaining("Keep it whole."),
    });
    expect(agent.agentLog?.[2]).toMatchObject({ kind: "asked", outcome: "answered" });
  });

  test("keeps the newest entries, in the order they began", async () => {
    const { withEntry, MAX_AGENT_LOG } = await import("./lib/agentLog");
    const entry = (at: number) =>
      ({ kind: "asked", at, ms: 1, outcome: "answered", spent: 0 }) as const;
    const step = {
      agentLog: Array.from({ length: MAX_AGENT_LOG }, (_, n) => entry(n + 10)),
    } as unknown as Doc<"runSteps">;
    const log = withEntry(step, entry(5));
    expect(log).toHaveLength(MAX_AGENT_LOG);
    expect(log[0].at).toBe(10);
    expect(withEntry(step, entry(100)).at(-1)!.at).toBe(100);
  });
});
