import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { addPerson, addTeam } from "../test.setup";
import {
  type Node,
  CLIP,
  setUp,
  agentAnswers,
  agentReplies,
  PAUSED,
  connectToolkit,
} from "./agentStep.testkit";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.AGENT_URL;
  delete process.env.MASTRA_JWT_SECRET;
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
    const runId = await maya.as.mutation(api.automations.automationTries.testStep, {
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
    const shown = await maya.as.query(api.automations.runs.get, { runId });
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

    const offered = await maya.as.query(api.automations.runs.reachedStep, {
      automationId,
      nodeId: "after",
    });
    expect(offered.map((one) => [one.runId, one.startedWith])).toEqual([
      [past._id, "interview cut.mp4"],
    ]);

    const runId = await maya.as.mutation(api.automations.automationTries.testStepFromRun, {
      automationId,
      node: edited,
      runId: past._id,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    // Only the tested step asked the agent, with the past run's answer filled in.
    expect(asked).toHaveLength(3);
    expect(asked[2].body.prompt).toBe("Make it tighter: A long post about pricing.");
    const shown = await maya.as.query(api.automations.runs.get, { runId });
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
    const again = await maya.as.query(api.automations.runs.reachedStep, {
      automationId,
      nodeId: "after",
    });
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
    const runId = await maya.as.mutation(api.automations.automationTries.testStepFromRun, {
      automationId,
      node: edited,
      runId: (await state()).run._id,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const againId = await maya.as.mutation(api.automations.runs.runAgain, { runId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked).toHaveLength(4);
    expect(asked[3].body.prompt).toBe("Make it tighter: A long post about pricing.");
    const shown = await maya.as.query(api.automations.runs.get, { runId: againId });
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
    expect(
      await maya.as.query(api.automations.runs.reachedStep, { automationId, nodeId: "after" }),
    ).toEqual([]);
    await expect(
      maya.as.mutation(api.automations.automationTries.testStepFromRun, {
        automationId,
        node: edited,
        runId: past._id,
      }),
    ).rejects.toThrow("That run did not finish the steps before this one.");
    await expect(
      maya.as.mutation(api.automations.automationTries.testStepFromRun, {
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
      other.as.mutation(api.automations.automationTries.testStepFromRun, {
        automationId,
        node: edited,
        runId: (await state()).run._id,
      }),
    ).rejects.toThrow();
    expect(
      await other.as.query(api.automations.runs.reachedStep, { automationId, nodeId: "after" }),
    ).toEqual([]);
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
    await maya.as.mutation(api.automations.automationTries.testStep, {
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
    const last = await maya.as.query(api.automations.insertData.lastRun, { automationId });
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
    const tested = await maya.as.mutation(api.automations.automationTries.testStep, {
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
    const offered = await maya.as.query(api.automations.runs.reachedStep, {
      automationId,
      nodeId: "after",
    });
    expect(offered.map((one) => [one.runId, one.testOf])).toEqual([[tested, "Agent"]]);
    const runId = await maya.as.mutation(api.automations.automationTries.testStepFromRun, {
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
    expect((await maya.as.query(api.automations.runs.get, { runId }))?.status).toBe("done");
  });
});
