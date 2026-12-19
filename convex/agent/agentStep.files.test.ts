import { afterEach, describe, expect, test, vi } from "vitest";
import type { Doc } from "../_generated/dataModel";
import { api, internal } from "../_generated/api";
import { isStuck, STUCK_AFTER_MS } from "../automations/stuck";
import { addPerson, backend } from "../test.setup";
import { templateSteps } from "../lib/stepInputs";
import {
  setUp,
  agentReplies,
  PAUSED,
  connectToolkit,
  TRIM,
  CLIPS,
  answersPerFile,
} from "./agentStep.testkit";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.AGENT_URL;
  delete process.env.MASTRA_JWT_SECRET;
});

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
    const page = await maya.as.query(api.automations.runs.get, { runId: run._id });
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
    const waiting = await maya.as.query(api.automations.runs.waitingApprovals, {
      organizationId: run.organizationId,
    });
    expect(waiting.map((one) => one.runStepId)).toEqual([files[0]._id]);

    // Saying no from the run page lets that file's agent carry on.
    await maya.as.mutation(api.automations.runs.decide, {
      runStepId: files[0]._id,
      approved: false,
      reason: "Keep it whole.",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const done = await maya.as.query(api.automations.runs.get, { runId: run._id });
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
    const page = await maya.as.query(api.automations.runs.get, { runId: run._id });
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
    const last = await maya.as.query(api.automations.insertData.lastRun, { automationId });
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
    await t.mutation(internal.automations.jobs.finish, {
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
    const page = await viewer.as.query(api.automations.runs.get, { runId: run._id });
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

    await maya.as.mutation(api.automations.runs.decide, {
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
    const { withEntry, MAX_AGENT_LOG } = await import("../lib/agentLog");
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
