import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { fileNames, nowIn } from "./agentStep";
import { isStuck, STUCK_AFTER_MS } from "../automations/stuck";
import { addPerson } from "../test.setup";
import { AGENT_URL, CLIP, setUp, agentAnswers, agentReplies, PAUSED } from "./agentStep.testkit";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.AGENT_URL;
  delete process.env.MASTRA_JWT_SECRET;
});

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
    expect(await maya.as.query(api.automations.insertData.lastRun, { automationId })).toBeNull();
    await start();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const last = await maya.as.query(api.automations.insertData.lastRun, { automationId });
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
    expect(
      await outsider.as.query(api.automations.insertData.lastRun, { automationId }),
    ).toBeNull();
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
    await t.mutation(internal.agent.agentStep.pickUp, {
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
    await t.mutation(internal.agent.agentStep.pickUp, { runStepId: stepId, result: { urls: [] } });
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
    await t.mutation(internal.agent.agentStep.pickUp, { runStepId: stepId, result: {} });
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
    await t.mutation(internal.agent.agentStep.pickUp, { runStepId: stepId, result: {} });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked).toHaveLength(0);
    expect((await state()).agent.stage).toBe("paused");
  });
});
