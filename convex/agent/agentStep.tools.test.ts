import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { isStuck, STUCK_AFTER_MS } from "../automations/stuck";
import {
  AGENT_URL,
  CLIP,
  setUp,
  agentReplies,
  PAUSED,
  connectToolkit,
  TRIM,
} from "./agentStep.testkit";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.AGENT_URL;
  delete process.env.MASTRA_JWT_SECRET;
});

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

    await t.mutation(internal.automations.jobs.finish, {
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
    await t.mutation(internal.automations.jobs.finish, {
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
    const page = await maya.as.query(api.automations.runs.get, { runId: run._id });
    const shown = page!.steps.find((one) => one._id === agent._id)!;
    expect(shown.approval).toMatchObject({ mayDecide: true, asked: [] });
    expect(shown.toolAsk).toMatchObject({ tool: "trim_video", files: ["interview cut.mp4"] });
    expect(shown.toolAsk!.settings.find((one) => one.name === "end")).toMatchObject({
      value: "00:00:30",
      mayChange: true,
    });
    const waiting = await maya.as.query(api.automations.runs.waitingApprovals, {
      organizationId: run.organizationId,
    });
    expect(waiting.map((one) => one.toolAsk?.tool)).toEqual(["trim_video"]);
  });

  test("approved with a change: the job runs with the person's setting, once", async () => {
    const { t, state, maya } = await asking();
    const { agent } = await state();
    const as = maya.as;
    await as.mutation(api.automations.runs.decide, {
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
      as.mutation(api.automations.runs.decide, { runStepId: agent._id, approved: false }),
    ).rejects.toThrow("Someone has already decided this.");
  });

  test("declined: the agent carries on without the tool", async () => {
    const { t, state, maya, asked } = await asking({ text: "Left it as it was." });
    const { agent } = await state();
    const as = maya.as;
    await as.mutation(api.automations.runs.decide, {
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
    const planned = await t.query(internal.review.chatAlerts.plan, { alertId: alert._id });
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
    const bad = await t.mutation(internal.review.chatAlerts.decideFromChat, {
      runStepId: agent._id,
      userId: maya.id,
      decision: "approve",
      app: "slack",
      reply: "Start: 00:00:05",
    });
    expect(bad).toEqual({ ok: false, message: "Start is set on the step and can't be changed." });
    expect((await state()).agent.status).toBe("waiting_approval");

    const answer = await t.mutation(internal.review.chatAlerts.decideFromChat, {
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
    const answer = await t.mutation(internal.review.chatAlerts.decideFromChat, {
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
    const found = await t.query(internal.review.chatAlerts.toSettle, { runStepId: agent._id });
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
