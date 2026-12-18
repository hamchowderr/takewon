import { describe, expect, test } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { agentToken } from "../agent/agentToken.testkit";
import { addPerson } from "../test.setup";
import { startRun } from "../lib/runStart";
import { type Backend, setUp, call, asClient } from "./mcp.testkit";

describe("approvals over MCP", () => {
  const FILE = "https://files.example/station_interview.mp4";

  async function waiting(reviewers?: string[]) {
    const setup = await setUp();
    const runId = await setup.t.run(async (ctx) => {
      const id = await ctx.db.insert("automations", {
        organizationId: setup.team,
        name: "Client ads",
        enabled: true,
        trigger: { kind: "webhook" },
        nodes: [
          {
            id: "approval",
            kind: "approval",
            input: reviewers ? { reviewers } : {},
            position: { x: 0, y: 0 },
          },
        ],
        edges: [],
        hookToken: "token-2",
        nextRunAt: null,
        createdBy: setup.owner.id,
        updatedAt: Date.now(),
      });
      const automation = await ctx.db.get(id);
      const started = await startRun(ctx, automation!, "webhook", { file_url: FILE }, null);
      if (!started.ok) throw new Error(started.message);
      return started.runId;
    });
    return { ...setup, runId };
  }

  test("lists what is waiting with the files to look at, and approves it", async () => {
    const { t, key, runId } = await waiting();
    const listed = await call(t, key, "list_approvals");
    expect(listed.data.approvals).toEqual([
      expect.objectContaining({
        run_id: runId,
        automation: "Client ads",
        asked: "anyone on the team",
        you_may_decide: true,
        files: ["station_interview.mp4"],
        address: expect.stringContaining(`/runs/${runId}`),
      }),
    ]);
    const checked = await call(t, key, "check_run", { run_id: runId });
    expect(checked.data.approval).toMatchObject({
      approval_id: listed.data.approvals[0].approval_id,
      you_may_decide: true,
    });

    const decided = await call(t, key, "decide_approval", {
      approval_id: listed.data.approvals[0].approval_id,
      decision: "approve",
    });
    expect(decided.data).toMatchObject({ decided: "approved", run_id: runId });
    const run = await t.run((ctx) => ctx.db.get(runId as Id<"runs">));
    expect(run?.status).toBe("done");
    expect((await call(t, key, "list_approvals")).data.approvals).toEqual([]);
    const again = await call(t, key, "decide_approval", {
      approval_id: listed.data.approvals[0].approval_id,
      decision: "send_back",
    });
    expect(again).toMatchObject({ isError: true, text: "Someone has already decided this." });
  });

  test("sends one back, which stops the run", async () => {
    const { t, key, runId } = await waiting();
    const [approval] = (await call(t, key, "list_approvals")).data.approvals;
    await call(t, key, "decide_approval", {
      approval_id: approval.approval_id,
      decision: "send_back",
    });
    const run = await t.run((ctx) => ctx.db.get(runId as Id<"runs">));
    expect(run?.status).toBe("failed");
  });

  test("keeps to the reviewers it names, and to the team", async () => {
    const setup = await setUp();
    const ana = await addPerson(setup.t, "Ana Reyes", [setup.team]);
    const { t, team, member, other, otherTeam } = setup;
    const runId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("automations", {
        organizationId: team,
        name: "Client ads",
        enabled: true,
        trigger: { kind: "webhook" },
        nodes: [
          {
            id: "approval",
            kind: "approval",
            input: { reviewers: [ana.id] },
            position: { x: 0, y: 0 },
          },
        ],
        edges: [],
        hookToken: "token-3",
        nextRunAt: null,
        createdBy: setup.owner.id,
        updatedAt: Date.now(),
      });
      const started = await startRun(
        ctx,
        (await ctx.db.get(id))!,
        "webhook",
        { file_url: FILE },
        null,
      );
      if (!started.ok) throw new Error(started.message);
      return started.runId;
    });
    // Theo is on the team but not named, so his agent sees it and cannot decide.
    const { approvals } = await t.query(internal.mcp.mcp.approvals, {
      organizationId: team,
      userId: member.id,
    });
    expect(approvals[0]).toMatchObject({
      run_id: runId,
      you_may_decide: false,
      asked: ["Ana Reyes"],
    });
    await expect(
      t.mutation(internal.mcp.mcp.decide, {
        organizationId: team,
        userId: member.id,
        approvalId: approvals[0].approval_id,
        approve: true,
      }),
    ).rejects.toThrow(/Ana Reyes/);

    const otherKey = await agentToken(t, other, otherTeam);
    const reach = await call(t, otherKey, "decide_approval", {
      approval_id: approvals[0].approval_id,
      decision: "approve",
    });
    expect(reach).toMatchObject({ isError: true, text: expect.stringMatching(/no approval/) });

    await t.mutation(internal.mcp.mcp.decide, {
      organizationId: team,
      userId: ana.id,
      approvalId: approvals[0].approval_id,
      approve: true,
    });
    expect((await t.run((ctx) => ctx.db.get(runId as Id<"runs">)))?.status).toBe("done");
  });
});

describe("asking the person in the chat", () => {
  test("asks which file to run on, and runs on the one picked", async () => {
    const { t, automationId, uploadId, key } = await setUp();
    const asked = await asClient(t, key, { forms: true }, "tools/call", {
      name: "start_automation",
      arguments: { automation_id: automationId },
    });
    expect(asked.body.result).toMatchObject({
      resultType: "input_required",
      inputRequests: {
        file: {
          method: "elicitation/create",
          params: {
            mode: "form",
            message: expect.stringContaining('"Weekly clips"'),
            requestedSchema: {
              type: "object",
              properties: {
                upload_id: { oneOf: [{ const: uploadId, title: "episode 12.mp4" }] },
                file_url: { type: "string", format: "uri" },
              },
            },
          },
        },
      },
    });
    expect(await t.run((ctx) => ctx.db.query("runs").collect())).toHaveLength(0);

    const picked = await asClient(t, key, { forms: true }, "tools/call", {
      name: "start_automation",
      arguments: { automation_id: automationId },
      inputResponses: { file: { action: "accept", content: { upload_id: uploadId } } },
    });
    expect(picked.body.result.resultType).toBe("complete");
    const run = await t.run((ctx) =>
      ctx.db.get(picked.body.result.structuredContent.run_id as Id<"runs">),
    );
    expect(run?.trigger).toEqual({ file_url: `upload:${uploadId}` });
  });

  test("starts nothing when the person closes the form, and older clients get no form", async () => {
    const { t, automationId, key } = await setUp();
    const closed = await asClient(t, key, { forms: true }, "tools/call", {
      name: "start_automation",
      arguments: { automation_id: automationId },
      inputResponses: { file: { action: "cancel" } },
    });
    expect(closed.body.result).toMatchObject({
      isError: true,
      content: [{ text: "The person closed the form without choosing, so nothing was started." }],
    });
    expect(await t.run((ctx) => ctx.db.query("runs").collect())).toHaveLength(0);
    // A client that cannot show forms runs it without a file, as before.
    const plain = await call(t, key, "start_automation", { automation_id: automationId });
    expect(plain.isError).toBe(false);
  });

  test("asks before switching an automation on, and leaves it off when told no", async () => {
    const { t, automationId, key } = await setUp();
    await call(t, key, "change_automation", {
      automation_id: automationId,
      operations: [{ op: "trigger", trigger: { kind: "trigger:webhook" } }],
    });
    await call(t, key, "publish_automation", { automation_id: automationId });
    const args = { automation_id: automationId, on: true };
    const asked = await asClient(t, key, { forms: true }, "tools/call", {
      name: "switch_automation",
      arguments: args,
    });
    expect(asked.body.result.inputRequests.switch_on.params.message).toBe(
      'Switch on "Weekly clips"? From then on it runs by itself on: its webhook address.',
    );
    const no = await asClient(t, key, { forms: true }, "tools/call", {
      name: "switch_automation",
      arguments: args,
      inputResponses: { switch_on: { action: "decline" } },
    });
    expect(no.body.result.isError).toBe(true);
    expect((await t.run((ctx) => ctx.db.get(automationId)))?.enabled).toBe(false);
    const yes = await asClient(t, key, { forms: true }, "tools/call", {
      name: "switch_automation",
      arguments: args,
      inputResponses: { switch_on: { action: "accept", content: {} } },
    });
    expect(yes.body.result.structuredContent).toMatchObject({ on: true });
    expect((await t.run((ctx) => ctx.db.get(automationId)))?.enabled).toBe(true);
    // Switching off needs no question.
    const off = await asClient(t, key, { forms: true }, "tools/call", {
      name: "switch_automation",
      arguments: { automation_id: automationId, on: false },
    });
    expect(off.body.result.structuredContent).toMatchObject({ on: false });
  });
});

describe("approvals asked in the chat, and runs as tasks", () => {
  const FILE = "https://files.example/station_interview.mp4";

  async function waiting() {
    const setup = await setUp();
    const runId = await setup.t.run(async (ctx) => {
      const id = await ctx.db.insert("automations", {
        organizationId: setup.team,
        name: "Client ads",
        enabled: true,
        trigger: { kind: "webhook" },
        nodes: [{ id: "approval", kind: "approval", input: {}, position: { x: 0, y: 0 } }],
        edges: [],
        hookToken: "token-2",
        nextRunAt: null,
        createdBy: setup.owner.id,
        updatedAt: Date.now(),
      });
      const automation = await ctx.db.get(id);
      const started = await startRun(ctx, automation!, "webhook", { file_url: FILE }, null);
      if (!started.ok) throw new Error(started.message);
      return started.runId;
    });
    const [approval] = (await call(setup.t, setup.key, "list_approvals")).data.approvals;
    return { ...setup, runId, approvalId: approval.approval_id as string };
  }

  const stepError = (t: Backend, runId: string) =>
    t.run(async (ctx) => {
      const [step] = await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", runId as Id<"runs">))
        .collect();
      return step.error;
    });

  test("asks what should change when sending back, and shows it on the run", async () => {
    const { t, key, runId, approvalId } = await waiting();
    const args = { approval_id: approvalId, decision: "send_back" };
    const asked = await asClient(t, key, { forms: true }, "tools/call", {
      name: "decide_approval",
      arguments: args,
    });
    expect(asked.body.result.inputRequests.send_back.params).toMatchObject({
      message: 'Send back "Client ads" at Approval? The run stops there.',
      requestedSchema: { properties: { reason: { type: "string" } } },
    });
    const sent = await asClient(t, key, { forms: true }, "tools/call", {
      name: "decide_approval",
      arguments: args,
      inputResponses: { send_back: { action: "accept", content: { reason: "Louder music" } } },
    });
    expect(sent.body.result.structuredContent).toMatchObject({ decided: "sent back" });
    expect(await stepError(t, runId)).toBe("Sent back: Louder music");
  });

  test("takes a reason given straight away, and the run page's button asks nothing", async () => {
    const first = await waiting();
    await asClient(first.t, first.key, { forms: true }, "tools/call", {
      name: "decide_approval",
      arguments: { approval_id: first.approvalId, decision: "send_back", reason: "Wrong logo" },
    });
    expect(await stepError(first.t, first.runId)).toBe("Sent back: Wrong logo");

    const second = await waiting();
    const pressed = await asClient(second.t, second.key, { forms: true }, "tools/call", {
      name: "decide_approval",
      arguments: { approval_id: second.approvalId, decision: "send_back", reason: "" },
    });
    expect(pressed.body.result.resultType).toBe("complete");
    expect(await stepError(second.t, second.runId)).toBe("Rejected at the approval step.");
  });

  test("a chat app that follows tasks gets the run as one, and decides its review in a form", async () => {
    const { t, key, automationId, uploadId, runId, approvalId } = await waiting();
    const can = { forms: true, tasks: true };
    const discovered = await asClient(t, key, can, "server/discover");
    expect(discovered.body.result.capabilities.extensions["io.modelcontextprotocol/tasks"]).toEqual(
      {},
    );

    const started = await asClient(t, key, can, "tools/call", {
      name: "start_automation",
      arguments: { automation_id: automationId, upload_id: uploadId },
    });
    expect(started.body.result).toMatchObject({
      resultType: "task",
      status: "working",
      statusMessage: 'Running "Weekly clips".',
      pollIntervalMs: 5000,
      ttlMs: null,
    });
    const working = await asClient(t, key, can, "tasks/get", {
      taskId: started.body.result.taskId,
    });
    expect(working.body.result).toMatchObject({
      resultType: "complete",
      status: "working",
      statusMessage: "Step 1 of 2: Trim video.",
    });
    expect(
      (await asClient(t, key, can, "tasks/cancel", { taskId: started.body.result.taskId })).body
        .result,
    ).toEqual(expect.objectContaining({ resultType: "complete" }));
    const cancelled = await asClient(t, key, can, "tasks/get", {
      taskId: started.body.result.taskId,
    });
    expect(cancelled.body.result.status).toBe("cancelled");

    // The waiting run, as a task: its review is asked as a form, and answered by update.
    const review = await asClient(t, key, can, "tasks/get", { taskId: runId });
    expect(review.body.result).toMatchObject({
      status: "input_required",
      inputRequests: {
        [`review:${approvalId}`]: {
          method: "elicitation/create",
          params: { message: expect.stringContaining("station_interview.mp4") },
        },
      },
    });
    await asClient(t, key, can, "tasks/update", {
      taskId: runId,
      inputResponses: {
        [`review:${approvalId}`]: { action: "accept", content: { decision: "approve" } },
      },
    });
    const done = await asClient(t, key, can, "tasks/get", { taskId: runId });
    expect(done.body.result).toMatchObject({
      status: "completed",
      result: {
        isError: false,
        structuredContent: { status: "done", files: ["station_interview.mp4"] },
      },
    });
  });

  test("tasks keep to the team and to clients that follow them; the run page gets a plain result", async () => {
    const { t, key, other, otherTeam, runId, automationId, uploadId } = await waiting();
    const theirs = { key: await agentToken(t, other, otherTeam) };
    const can = { tasks: true };
    expect(
      (await asClient(t, theirs.key, can, "tasks/get", { taskId: runId })).body.error.code,
    ).toBe(-32602);
    expect((await asClient(t, key, can, "tasks/get", { taskId: "nope" })).body.error.code).toBe(
      -32602,
    );
    expect((await asClient(t, key, {}, "tasks/get", { taskId: runId })).body.error.code).toBe(
      -32021,
    );
    // Someone not asked to decide, or an app without forms, just sees it waiting.
    const plain = await asClient(t, key, can, "tasks/get", { taskId: runId });
    expect(plain.body.result).toMatchObject({
      status: "working",
      statusMessage: "Waiting at Approval for someone on the team to decide.",
    });
    const withPage = await asClient(t, key, { tasks: true, apps: true }, "tools/call", {
      name: "start_automation",
      arguments: { automation_id: automationId, upload_id: uploadId },
    });
    expect(withPage.body.result).toMatchObject({ resultType: "complete", isError: false });
  });
});
