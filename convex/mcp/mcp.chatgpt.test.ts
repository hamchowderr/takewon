import { describe, expect, test } from "vitest";
import type { Id } from "../_generated/dataModel";
import { agentToken } from "../agent/agentToken.testkit";
import { setUp, rpc, call } from "./mcp.testkit";

describe("the MCP server in ChatGPT", () => {
  const chatgpt = async () => {
    const setup = await setUp();
    const key = await agentToken(
      setup.t,
      setup.owner,
      setup.team,
      "ChatGPT",
      "https://chatgpt.com/connector_platform_oauth_redirect",
    );
    return { ...setup, key };
  };

  test("lists and describes only the editing steps that have their own tool", async () => {
    const { t, key } = await chatgpt();
    const listed = await call(t, key, "list_step_types");
    expect(listed.data.index).toContain("step:video-caption (");
    expect(listed.data.index).not.toContain("step:storage-upload-s3");
    expect(listed.data.index).not.toMatch(/^send /m);
    const send = await call(t, key, "describe_step_type", { type: "send" });
    expect(send.isError).toBe(true);
    expect(send.text).toContain("editing steps");
  });

  test("builds only from editing steps, and changes nothing when asked for another", async () => {
    const { t, key } = await chatgpt();
    const made = await call(t, key, "create_automation", { name: "From ChatGPT" });
    const refused = await call(t, key, "change_automation", {
      automation_id: made.data.automation_id,
      operations: [
        { op: "add", type: "step:video-caption", id: "caption" },
        { op: "add", type: "send", id: "send" },
      ],
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("send");
    const stored = await t.run((ctx) => ctx.db.get(made.data.automation_id as Id<"automations">));
    expect(stored?.draft).toBeUndefined();
    const built = await call(t, key, "change_automation", {
      automation_id: made.data.automation_id,
      operations: [{ op: "add", type: "step:video-caption", id: "caption" }],
    });
    expect(built.isError).toBe(false);
  });

  test("runs an automation of editing steps, and sends one with other steps to takewon", async () => {
    const { t, automationId, uploadId, key } = await chatgpt();
    const started = await call(t, key, "start_automation", {
      automation_id: automationId,
      upload_id: uploadId,
    });
    expect(started.isError).toBe(false);

    await t.run((ctx) =>
      ctx.db.patch(automationId, {
        nodes: [
          { id: "trim", kind: "step", stepId: "video-trim", input: {}, position: { x: 0, y: 0 } },
          {
            id: "s3",
            kind: "step",
            stepId: "storage-upload-s3",
            input: {},
            position: { x: 300, y: 0 },
          },
        ],
        edges: [{ id: "e1", source: "trim", target: "s3" }],
      }),
    );
    const refused = await call(t, key, "start_automation", {
      automation_id: automationId,
      upload_id: uploadId,
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("Upload to S3");
    expect(refused.text).toContain("only be run in takewon");
  });

  test("publishes or switches on only automations and workflows of editing steps", async () => {
    const { t, team, owner, automationId, key } = await chatgpt();
    const withS3 = [
      {
        id: "trim",
        kind: "step" as const,
        stepId: "video-trim",
        input: {},
        position: { x: 0, y: 0 },
      },
      {
        id: "s3",
        kind: "step" as const,
        stepId: "storage-upload-s3",
        input: {},
        position: { x: 300, y: 0 },
      },
    ];
    const edges = [{ id: "e1", source: "trim", target: "s3" }];
    await t.run((ctx) =>
      ctx.db.patch(automationId, {
        nodes: withS3,
        edges,
        draft: {
          name: "Weekly clips",
          trigger: { kind: "upload", fileType: "video" },
          nodes: withS3,
          edges,
          updatedBy: owner.id,
          updatedAt: Date.now(),
        },
      }),
    );

    const published = await call(t, key, "publish_automation", { automation_id: automationId });
    expect(published.isError).toBe(true);
    expect(published.text).toContain("only be published in takewon");
    const switched = await call(t, key, "switch_automation", {
      automation_id: automationId,
      on: true,
    });
    expect(switched.isError).toBe(true);
    expect(switched.text).toContain("Upload to S3");
    expect(switched.text).toContain("only be switched on in takewon");
    expect((await t.run((ctx) => ctx.db.get(automationId)))?.enabled).toBe(false);

    const workflowId = await t.run((ctx) =>
      ctx.db.insert("workflows", {
        organizationId: team,
        name: "Chain",
        kind: "own",
        automationIds: [automationId],
        review: { on: false, reviewers: [] },
        createdBy: owner.id,
        updatedAt: Date.now(),
      }),
    );
    const workflow = await call(t, key, "switch_workflow", { workflow_id: workflowId, on: true });
    expect(workflow.isError).toBe(true);
    expect(workflow.text).toContain("only be switched on in takewon");

    // Switching off is always fine.
    const off = await call(t, key, "switch_automation", { automation_id: automationId, on: false });
    expect(off.isError).toBe(false);
  });

  test("offers and sets up only follow-ons made of editing steps", async () => {
    const { t, owner, team: teamId, automationId, key } = await chatgpt();
    const elsewhere = await call(t, await agentToken(t, owner, teamId), "describe_automation", {
      automation_id: automationId,
    });
    expect((elsewhere.data.followOns as { id: string }[]).map((each) => each.id)).toContain(
      "ready-to-post",
    );
    const described = await call(t, key, "describe_automation", { automation_id: automationId });
    const ids = (described.data.followOns as { id: string }[]).map((each) => each.id);
    expect(ids).not.toContain("ready-to-post");
    const refused = await call(t, key, "set_up_follow_on", {
      automation_id: automationId,
      follow_on: "ready-to-post",
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("only be set up in takewon");
    const team = await t.run((ctx) => ctx.db.query("automations").collect());
    expect(team).toHaveLength(1);
  });

  test("gets a tool for each editing step, with the step's settings as its inputs", async () => {
    const { t, key } = await chatgpt();
    const { body } = await rpc(t, key, "tools/list");
    const tools = body.result.tools as {
      name: string;
      inputSchema: { properties: Record<string, unknown>; required?: string[] };
      annotations: Record<string, boolean>;
    }[];
    const caption = tools.find((tool) => tool.name === "caption_video")!;
    expect(Object.keys(caption.inputSchema.properties)).toEqual(
      expect.arrayContaining(["upload_id", "file_url", "caption_style", "settings"]),
    );
    // The file the step works on comes from upload_id or file_url, not its own setting.
    expect(caption.inputSchema.properties).not.toHaveProperty("video_url");
    expect(caption.inputSchema.required ?? []).not.toContain("video_url");
    expect(caption.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(["make_clips", "follow_the_speaker", "start_automation"]),
    );
  });

  test("does one step on a file, kept under one automation for edits from ChatGPT", async () => {
    const { t, team, uploadId, key } = await chatgpt();
    const first = await call(t, key, "caption_video", {
      upload_id: uploadId,
      caption_style: "Bold",
    });
    expect(first.isError).toBe(false);
    expect(first.data).toMatchObject({ automation: "Caption video", status: "running" });
    const second = await call(t, key, "trim_video", { upload_id: uploadId, end: "00:00:10" });
    expect(second.isError).toBe(false);
    const runs = await t.run(async (ctx) =>
      Promise.all([first, second].map((each) => ctx.db.get(each.data.run_id as Id<"runs">))),
    );
    expect(runs.map((run) => run?.automationName)).toEqual(["Caption video", "Trim video"]);
    expect(runs[0]?.automationId).toBe(runs[1]?.automationId);
    expect(runs[0]?.nodes).toMatchObject([
      { kind: "step", stepId: "video-caption", input: { caption_style: "Bold" } },
    ]);
    const kept = await t.run((ctx) => ctx.db.get(runs[0]!.automationId));
    expect(kept).toMatchObject({
      organizationId: team,
      name: "Edits From ChatGPT",
      enabled: false,
    });

    const noFile = await call(t, key, "caption_video", {});
    expect(noFile.isError).toBe(true);
    expect(noFile.text).toContain("upload_id");
    const notOurs = await call(t, key, "make_clips", { upload_id: "nope", platform: "TikTok" });
    expect(notOurs.isError).toBe(true);
    expect(notOurs.text).toContain("no upload with that id");
  });

  test("other agents keep every step", async () => {
    const { t, automationId, uploadId, key } = await setUp();
    expect((await call(t, key, "list_step_types")).data.index).toContain("step:storage-upload-s3");
    await t.run((ctx) =>
      ctx.db.patch(automationId, {
        nodes: [
          {
            id: "s3",
            kind: "step",
            stepId: "storage-upload-s3",
            input: {},
            position: { x: 0, y: 0 },
          },
        ],
        edges: [],
      }),
    );
    const started = await call(t, key, "start_automation", {
      automation_id: automationId,
      upload_id: uploadId,
    });
    expect(started.isError).toBe(false);
    const { body } = await rpc(t, key, "tools/list");
    const names = (body.result.tools as { name: string }[]).map((tool) => tool.name);
    expect(names).not.toContain("caption_video");
    const unknown = await rpc(t, key, "tools/call", {
      name: "caption_video",
      arguments: { upload_id: uploadId },
    });
    expect(JSON.stringify(unknown.body)).toContain("caption_video");
    expect(unknown.body.result?.structuredContent).toBeUndefined();
  });
});
