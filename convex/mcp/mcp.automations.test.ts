import { describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel.d";
import { OPERATION_SCHEMA } from "../lib/mcpContent";
import { operationValidator } from "../tables/validators";
import { agentToken } from "../agent/agentToken.testkit";
import { turnTrialsOn } from "../team/trial.testkit";
import { setUp, rpc, call } from "./mcp.testkit";

describe("building automations through MCP", () => {
  test("spells out every change change_automation takes, one exact shape each", () => {
    const taken = operationValidator.members.map((member) => member.fields.op.value);
    const shown = OPERATION_SCHEMA.oneOf.map((shape) => shape.properties.op.const);
    expect(shown).toEqual(taken);
    for (const [index, shape] of OPERATION_SCHEMA.oneOf.entries()) {
      const fields = operationValidator.members[index].fields as Record<
        string,
        { isOptional: string }
      >;
      expect(Object.keys(shape.properties).sort()).toEqual(Object.keys(fields).sort());
      const needed = Object.keys(fields).filter((name) => fields[name].isOptional === "required");
      expect([...shape.required].sort()).toEqual(needed.sort());
      expect(shape.additionalProperties).toBe(false);
      expect(shape.description).toBeTruthy();
    }
  });

  test("suggests follow-ons when describing one, and builds one wired after it", async () => {
    const { t, team, owner, key } = await setUp();
    const lyric = await owner.as.mutation(api.automations.automations.create, {
      organizationId: team,
      name: "",
      starterId: "lyric-video",
    });
    const described = await call(t, key, "describe_automation", { automation_id: lyric });
    expect(described.data.followOns).toEqual([
      expect.objectContaining({ id: "lyric-video-vertical" }),
    ]);
    const made = await call(t, key, "set_up_follow_on", {
      automation_id: lyric,
      follow_on: "lyric-video-vertical",
    });
    expect(made.data).toMatchObject({ on: true, problem: null });
    const follower = await t.run((ctx) => ctx.db.get(made.data.automation_id as Id<"automations">));
    expect(follower?.trigger).toMatchObject({ kind: "finished", automationId: lyric });
    const missing = await call(t, key, "set_up_follow_on", { automation_id: lyric });
    expect(missing.isError).toBe(true);
  });

  test("creates one and builds it, always as a draft, and describes it back", async () => {
    const { t, team, owner, key } = await setUp();
    const made = await call(t, key, "create_automation", { name: "From Claude" });
    expect(made.data).toMatchObject({
      automation_id: expect.any(String),
      address: expect.stringContaining(`/automations/${made.data.automation_id}`),
    });
    const changed = await call(t, key, "change_automation", {
      automation_id: made.data.automation_id,
      operations: [
        { op: "trigger", trigger: { kind: "trigger:upload", fileType: "video" } },
        { op: "add", type: "step:video-trim", id: "trim" },
      ],
    });
    expect(changed.isError).toBe(false);
    expect(changed.data).toMatchObject({
      draft: true,
      outline: expect.stringContaining("step:video-trim"),
    });
    const stored = await t.run((ctx) => ctx.db.get(made.data.automation_id as Id<"automations">));
    // The published version is untouched until someone publishes the draft.
    expect(stored).toMatchObject({ organizationId: team, createdBy: owner.id, nodes: [] });
    expect(stored?.draft?.nodes.map((node) => node.id)).toEqual(["trim"]);

    const described = await call(t, key, "describe_automation", {
      automation_id: made.data.automation_id,
    });
    expect(described.data).toMatchObject({ name: "From Claude", draft: true });
  });

  test("keeps changes to an existing automation as a draft too, and runs the draft when asked", async () => {
    const { t, automationId, uploadId, key } = await setUp();
    await call(t, key, "change_automation", {
      automation_id: automationId,
      operations: [{ op: "rename", id: "trim", label: "Shorten" }],
    });
    const stored = await t.run((ctx) => ctx.db.get(automationId));
    expect(stored?.nodes[0].label).toBeUndefined();
    expect(stored?.draft?.nodes[0].label).toBe("Shorten");

    const started = await call(t, key, "start_automation", {
      automation_id: automationId,
      upload_id: uploadId,
      version: "draft",
    });
    const checked = await call(t, key, "check_run", { run_id: started.data.run_id });
    expect(checked.data.steps[0].step).toBe("Shorten");
  });

  test("chooses how files meet where two lines join", async () => {
    const { t, key } = await setUp();
    const made = await call(t, key, "create_automation", { name: "Paired" });
    const changed = await call(t, key, "change_automation", {
      automation_id: made.data.automation_id,
      operations: [
        { op: "trigger", trigger: { kind: "trigger:upload", fileType: "video" } },
        { op: "add", type: "step:video-trim", id: "a" },
        { op: "add", type: "step:video-trim", id: "b" },
        { op: "add", type: "step:video-trim", id: "both", after: "a", join: ["b"] },
        { op: "meet", id: "both", mode: "first" },
      ],
    });
    expect(changed.isError).toBe(false);
    const stored = await t.run((ctx) => ctx.db.get(made.data.automation_id as Id<"automations">));
    expect(stored?.draft?.nodes.find((node) => node.id === "both")?.join).toBe("first");
  });

  test("says plainly when a change cannot be made, and keeps to the team", async () => {
    const { t, other, otherTeam, automationId, key } = await setUp();
    const wrong = await call(t, key, "change_automation", {
      automation_id: automationId,
      operations: [{ op: "remove", ids: ["no-such-step"] }],
    });
    expect(wrong.isError).toBe(true);
    const badShape = await call(t, key, "change_automation", {
      automation_id: automationId,
      operations: [{ op: "add" }],
    });
    expect(badShape).toMatchObject({ isError: true });
    const otherKey = await agentToken(t, other, otherTeam);
    const reach = await call(t, otherKey, "change_automation", {
      automation_id: automationId,
      operations: [{ op: "name", name: "Mine now" }],
    });
    expect(reach).toMatchObject({
      isError: true,
      text: expect.stringMatching(/no automation with that id/),
    });
  });

  test("lists step types, and one type's settings", async () => {
    const { t, key } = await setUp();
    const index = await call(t, key, "list_step_types");
    expect(index.data.index).toContain("step:video-caption");
    const one = await call(t, key, "describe_step_type", { type: "step:video-caption" });
    expect(one.data.type).toBeTruthy();
    const missing = await call(t, key, "describe_step_type", {});
    expect(missing).toMatchObject({ isError: true, text: expect.stringMatching(/type is needed/) });
  });

  test("adds an Agent step with a tool, and names what is wrong with one", async () => {
    const { t, key } = await setUp();
    const index = await call(t, key, "list_step_types");
    expect(index.data.index).toMatch(/^agent .*uses AI on every run/m);
    const agent = await call(t, key, "describe_step_type", { type: "agent" });
    expect(Object.keys(agent.data.type.settings.properties)).toEqual(
      expect.arrayContaining(["prompt", "answer", "files", "tools"]),
    );

    const made = await call(t, key, "create_automation", { name: "Best Clip" });
    const changed = await call(t, key, "change_automation", {
      automation_id: made.data.automation_id,
      operations: [
        { op: "trigger", trigger: { kind: "trigger:upload", fileType: "video" } },
        {
          op: "add",
          type: "agent",
          id: "pick",
          settings: {
            prompt: "Pick the strongest moment and trim the video to it.",
            answer: "fields",
            fields: [{ name: "title", description: "A short title for the clip." }],
            files: "all",
            tools: [
              {
                type: "step:video-trim",
                name: "trim_video",
                whenToUse: "To cut the video down to the moment you picked.",
                decides: ["start", "end"],
                maxUses: 2,
              },
            ],
          },
        },
      ],
    });
    expect(changed.isError).toBe(false);
    expect(changed.data.problems).toEqual([]);
    const stored = await t.run((ctx) => ctx.db.get(made.data.automation_id as Id<"automations">));
    const node = stored?.draft?.nodes.find((one) => one.id === "pick");
    expect(node).toMatchObject({
      kind: "agent",
      input: { files: "all", tools: [expect.objectContaining({ name: "trim_video" })] },
    });

    const wrong = await call(t, key, "change_automation", {
      automation_id: made.data.automation_id,
      operations: [
        {
          op: "set",
          id: "pick",
          settings: {
            tools: [{ type: "step:video-trim", name: "Trim It", whenToUse: "To cut it." }],
          },
        },
      ],
    });
    expect(wrong.data.problems).toEqual([
      expect.objectContaining({
        nodeId: "pick",
        message: expect.stringContaining('The tool "Trim It" needs a name'),
      }),
    ]);
  });
});

describe("the MCP server once nothing new can start", () => {
  test("a blocked team, or one whose trial is over, is told why and nothing runs", async () => {
    const { t, team, key } = await setUp();
    expect((await rpc(t, key, "tools/list")).status).toBe(200);
    await t.mutation(internal.automations.blocks.blockTeam, { organizationId: team });
    const blocked = await rpc(t, key, "tools/list");
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.message).toMatch(/paused/);
    expect(typeof blocked.body.id).toBe("number");

    await t.mutation(internal.automations.blocks.unblockTeam, { organizationId: team });
    turnTrialsOn();
    await t.run((ctx) =>
      ctx.db.insert("teamTrials", { organizationId: team, startedAt: 0, endsAt: 1 }),
    );
    const ended = await rpc(t, key, "tools/list");
    expect(ended.status).toBe(403);
    expect(ended.body.error.message).toMatch(/trial has ended/);
  });

  test("an AI client stuck in a loop is slowed down", async () => {
    const { t, key } = await setUp();
    // The clock stands still, so the allowance does not refill while signed-in calls,
    // which take longer to check than the old keys did, are made.
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      for (let i = 0; i < 60; i++) expect((await rpc(t, key, "tools/list")).status).toBe(200);
      // Calls are counted in the background, so the limit holds once the count lands.
      let last = 0;
      for (let i = 0; i < 50 && last !== 429; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        last = (await rpc(t, key, "tools/list")).status;
      }
      expect(last).toBe(429);
    } finally {
      clock.mockRestore();
    }
  });
});

describe("workflows over the MCP server", () => {
  test("sets one up from an automation, lists it and switches it, only for the team", async () => {
    const { t, member, other, otherTeam, automationId, key } = await setUp();
    const made = await call(t, key, "set_up_workflow", {
      automation_id: automationId,
      name: "Weekly drop",
      kind: "quick",
      review: { on: true, reviewers: [member.id], time_limit: 2, time_limit_unit: "days" },
    });
    expect(made.isError).toBe(false);
    expect(made.data).toMatchObject({
      made: true,
      name: "Weekly drop",
      kind: "Quick personal job",
      review: { reviewers: [member.id], time_limit: "2 days, then reject" },
      automations: [{ automation_id: automationId, reviewed_here: true }],
    });
    const listed = await call(t, key, "list_workflows");
    expect(listed.data).toEqual([expect.objectContaining({ workflow_id: made.data.workflow_id })]);

    const turnedOff = await call(t, key, "set_up_workflow", {
      automation_id: automationId,
      review: { on: false },
    });
    expect(turnedOff.data).toMatchObject({ made: false, review: null });

    const switched = await call(t, key, "switch_workflow", {
      workflow_id: made.data.workflow_id,
      on: false,
    });
    expect(switched.data).toEqual({ workflow_id: made.data.workflow_id, on: false });

    const otherKey = await agentToken(t, other, otherTeam);
    expect((await call(t, otherKey, "list_workflows")).data).toEqual([]);
    expect(
      await call(t, otherKey, "switch_workflow", { workflow_id: made.data.workflow_id, on: true }),
    ).toMatchObject({ isError: true, text: expect.stringMatching(/no workflow with that id/) });
    expect(
      await call(t, key, "set_up_workflow", { automation_id: automationId, kind: "film" }),
    ).toMatchObject({
      isError: true,
    });
  });
});

describe("publishing and switching on over MCP", () => {
  test("publishes the draft, then switches the automation on and off", async () => {
    const { t, automationId, key } = await setUp();
    const none = await call(t, key, "publish_automation", { automation_id: automationId });
    expect(none).toMatchObject({ isError: true, text: expect.stringMatching(/no draft/) });

    await call(t, key, "change_automation", {
      automation_id: automationId,
      operations: [
        { op: "rename", id: "trim", label: "Shorten" },
        { op: "trigger", trigger: { kind: "trigger:webhook" } },
      ],
    });
    const published = await call(t, key, "publish_automation", { automation_id: automationId });
    expect(published.data).toMatchObject({ published: true, on: false });
    const stored = await t.run((ctx) => ctx.db.get(automationId));
    expect(stored?.draft).toBeUndefined();
    expect(stored?.nodes[0].label).toBe("Shorten");

    const on = await call(t, key, "switch_automation", { automation_id: automationId, on: true });
    expect(on.data).toMatchObject({ on: true });
    expect((await t.run((ctx) => ctx.db.get(automationId)))?.enabled).toBe(true);
    await call(t, key, "switch_automation", { automation_id: automationId, on: false });
    expect((await t.run((ctx) => ctx.db.get(automationId)))?.enabled).toBe(false);
    const missing = await call(t, key, "switch_automation", { automation_id: automationId });
    expect(missing.isError).toBe(true);
  });

  test("refuses to switch on an automation that cannot run, saying why", async () => {
    const { t, automationId, key } = await setUp();
    // It starts on a new upload, and the team has no storage for uploads yet.
    const on = await call(t, key, "switch_automation", { automation_id: automationId, on: true });
    expect(on).toMatchObject({
      isError: true,
      text: "Connect a toolkit in Settings, under Toolkit, first.",
    });
    expect((await t.run((ctx) => ctx.db.get(automationId)))?.enabled).toBe(false);
  });
});

describe("a paid feature the copy's edition leaves out, over MCP", () => {
  test("switching on names the feature and the key, like the app does", async () => {
    const { t, team, owner, member, key } = await setUp();
    const automationId = await t.run((ctx) =>
      ctx.db.insert("automations", {
        organizationId: team,
        name: "Client ads",
        enabled: false,
        trigger: { kind: "webhook" },
        nodes: [
          {
            id: "approval",
            kind: "approval",
            input: { reviewers: [member.id] },
            position: { x: 0, y: 0 },
          },
        ],
        edges: [],
        hookToken: "token-3",
        nextRunAt: null,
        createdBy: owner.id,
        updatedAt: Date.now(),
      }),
    );
    process.env.LICENSE_GATES = "on";
    try {
      const on = await call(t, key, "switch_automation", { automation_id: automationId, on: true });
      expect(on).toMatchObject({
        isError: true,
        text: expect.stringMatching(/Approvals, which needs a takewon licence key/),
      });
    } finally {
      delete process.env.LICENSE_GATES;
    }
    expect((await t.run((ctx) => ctx.db.get(automationId)))?.enabled).toBe(false);
  });
});
