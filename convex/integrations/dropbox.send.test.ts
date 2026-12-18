import { describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { PIECE_BYTES } from "../lib/dropbox";
import {
  contentCalls,
  bucketSizes,
  toolkit,
  MAYA_TEAM,
  setUp,
  SetUp,
  connect,
  runScheduled,
} from "./dropbox.testkit";

describe("sending finished files to Dropbox", () => {
  async function finishedRun(setup: SetUp, size: number) {
    const automationId = await setup.t.run((ctx) =>
      ctx.db.insert("automations", {
        organizationId: setup.team,
        name: "Weekly shorts",
        enabled: true,
        trigger: { kind: "webhook" },
        nodes: [],
        edges: [],
        hookToken: "token",
        nextRunAt: null,
        createdBy: setup.owner.id,
        updatedAt: Date.now(),
      }),
    );
    const LINK = "https://r2.example/test-bucket";
    const JOB = "ca4934e3-5b1f-4c3e-9a77-0d2f1b6e8a10";
    const runId = await setup.t.run(async (ctx) => {
      const at = { x: 0, y: 0 };
      const runId = await ctx.db.insert("runs", {
        organizationId: setup.team,
        automationId,
        automationName: "Weekly shorts",
        status: "done",
        triggerKind: "manual",
        trigger: { file_url: `${LINK}/teams/${setup.team}/uploads/x/space.mp4` },
        nodes: [{ id: "caps", kind: "step", stepId: "video-caption", input: {}, position: at }],
        edges: [],
        error: null,
        startedBy: null,
        finishedAt: Date.now(),
      });
      await ctx.db.insert("runSteps", {
        runId,
        organizationId: setup.team,
        nodeId: "caps",
        status: "done",
        jobIds: [],
        outputs: [`${LINK}/${JOB}_captioned.mp4`],
        error: null,
        startedAt: 0,
        finishedAt: 0,
      });
      return runId;
    });
    toolkit.put(`${JOB}_captioned.mp4`, size);
    return { automationId, runId };
  }

  async function keep(setup: SetUp, runId: Id<"runs">, size: number) {
    const kept = await setup.t.action(internal.library.files.keepFinished, { runId });
    for (const key of kept) bucketSizes[`teams/${setup.team}/${key}`] = size;
    await runScheduled(setup.t);
    return kept;
  }

  test("the switch only shows to someone with Dropbox connected, and is off at first", async () => {
    const setup = await setUp();
    const { automationId } = await finishedRun(setup, 1000);
    expect(
      await setup.owner.as.query(api.integrations.dropbox.forAutomation, { automationId }),
    ).toBeNull();
    await connect(setup);
    expect(
      await setup.owner.as.query(api.integrations.dropbox.forAutomation, { automationId }),
    ).toEqual({
      on: false,
      canSwitch: true,
      account: "Jordan Lee",
      mine: true,
      folder: "/takewon/Weekly shorts",
    });
    await expect(
      setup.member.as.mutation(api.integrations.dropbox.setSend, { automationId, on: true }),
    ).rejects.toThrow(/Connect your Dropbox/);
  });

  test("switched off, nothing is sent", async () => {
    const setup = await setUp();
    await connect(setup);
    const { runId } = await finishedRun(setup, 1000);
    await keep(setup, runId, 1000);
    expect(contentCalls).toHaveLength(0);
  });

  test("a small file goes in one request, into the member's own folder", async () => {
    const setup = await setUp();
    await connect(setup, setup.member, MAYA_TEAM, "m1");
    const { automationId, runId } = await finishedRun(setup, 1000);
    await setup.member.as.mutation(api.integrations.dropbox.setSend, { automationId, on: true });
    const kept = await keep(setup, runId, 1000);
    expect(kept).toHaveLength(1);
    expect(contentCalls).toHaveLength(1);
    expect(contentCalls[0]).toMatchObject({ path: "files/upload", bytes: 1000, root: null });
    expect(contentCalls[0].arg).toMatchObject({ mode: "add", autorename: true });
    expect(String(contentCalls[0].arg.path)).toMatch(/^\/takewon\/Weekly shorts\/.+\.mp4$/);
    const sent = await setup.t.run((ctx) => ctx.db.query("dropboxSends").collect());
    expect(sent[0]).toMatchObject({ status: "done", size: 1000 });
    // Keeping the run's files again does not send them twice.
    await keep(setup, runId, 1000);
    expect(contentCalls).toHaveLength(1);
  });

  test("a big file goes in pieces, and a picked team folder is used as is", async () => {
    const setup = await setUp();
    await connect(setup, setup.member, MAYA_TEAM, "m1");
    const size = PIECE_BYTES * 2 + 1234;
    const { automationId, runId } = await finishedRun(setup, size);
    await setup.member.as.mutation(api.integrations.dropbox.setSend, {
      automationId,
      on: true,
      folder: "/Marketing/Shorts/",
    });
    await keep(setup, runId, size);
    expect(contentCalls.map((one) => one.path)).toEqual([
      "files/upload_session/start",
      "files/upload_session/append_v2",
      "files/upload_session/append_v2",
      "files/upload_session/finish",
    ]);
    expect(contentCalls.map((one) => one.bytes)).toEqual([PIECE_BYTES, PIECE_BYTES, 1234, 0]);
    expect(contentCalls[2].arg).toMatchObject({
      cursor: { session_id: "session-1", offset: PIECE_BYTES * 2 },
    });
    const finish = contentCalls[3].arg as { cursor: { offset: number }; commit: { path: string } };
    expect(finish.cursor.offset).toBe(size);
    expect(finish.commit.path).toMatch(/^\/Marketing\/Shorts\//);
    // A picked folder is read from the top of the team space.
    expect(JSON.parse(contentCalls[0].root ?? "{}")).toEqual({ ".tag": "root", root: "900" });
  });

  test("disconnecting Dropbox switches sending off", async () => {
    const setup = await setUp();
    await connect(setup);
    const { automationId } = await finishedRun(setup, 1000);
    await setup.owner.as.mutation(api.integrations.dropbox.setSend, { automationId, on: true });
    expect(
      (await setup.owner.as.query(api.integrations.dropbox.forAutomation, { automationId }))?.on,
    ).toBe(true);
    await setup.owner.as.mutation(api.integrations.dropbox.disconnect, {
      organizationId: setup.team,
    });
    const automation = await setup.t.run((ctx) => ctx.db.get(automationId));
    expect(automation?.dropboxSend).toBeUndefined();
    expect(await setup.t.run((ctx) => ctx.db.query("dropboxConnections").collect())).toHaveLength(
      0,
    );
  });
});
