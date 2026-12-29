import { describe, expect, test } from "vitest";
import type { Doc, Id } from "../_generated/dataModel";
import { withUncaptionedVideos } from "../lib/uncaptioned";
import { addTeam, backend } from "../test.setup";

const RAW = "https://files.example/out/clip-1.mp4";
const CAPTIONED = "https://files.example/out/clip-1-captioned.mp4";
const OTHER = "https://files.example/out/other.mp4";

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const ids = await t.run(async (ctx) => {
    const automationId = await ctx.db.insert("automations", {
      organizationId: team,
      name: "Clips",
      enabled: true,
      trigger: { kind: "manual" },
      nodes: [],
      edges: [],
      hookToken: "token",
      nextRunAt: null,
      createdBy: "maya",
      updatedAt: 0,
    });
    const run = (nodes: unknown[], parentRunId?: Id<"runs">) =>
      ctx.db.insert("runs", {
        organizationId: team,
        automationId,
        automationName: "Clips",
        status: "running",
        triggerKind: "manual",
        trigger: {},
        nodes,
        edges: [],
        error: null,
        startedBy: null,
        finishedAt: null,
        ...(parentRunId ? { parentRunId } : {}),
      } as never);
    const node = (id: string, stepId: string) => ({
      id,
      kind: "step",
      stepId,
      input: {},
      position: { x: 0, y: 0 },
    });
    const clips = await run([node("caption_1", "video-caption")]);
    const connectionId = await ctx.db.insert("toolkitConnections", {
      organizationId: team,
      baseUrl: "https://toolkit.example",
      apiKeyCipher: "x",
      apiKeyHint: "1234",
      status: "ok",
      buildNumber: null,
      lastCheckedAt: 0,
      lastError: null,
      createdBy: "maya",
    });
    const jobId = await ctx.db.insert("jobs", {
      organizationId: team,
      connectionId,
      webhookToken: "w",
      toolkitJobId: null,
      createdBy: "maya",
      startedAt: 0,
      finishedAt: 0,
      stepId: "video-caption",
      input: { video_url: RAW },
      status: "done",
      outputs: [CAPTIONED],
      error: null,
    } as never);
    await ctx.db.insert("runSteps", {
      runId: clips,
      organizationId: team,
      nodeId: "caption_1",
      status: "done",
      jobIds: [jobId],
      outputs: [CAPTIONED],
      error: null,
      startedAt: 0,
      finishedAt: 0,
    } as never);
    const thumbnails = await run([node("thumbnail_1", "image-thumbnail")], clips);
    return { thumbnails };
  });
  const plan = (urls: string[], stepId = "image-thumbnail") =>
    t.run(async (ctx) => {
      const run = (await ctx.db.get(ids.thumbnails)) as Doc<"runs">;
      return await withUncaptionedVideos(
        ctx,
        stepId,
        run,
        new Map(),
        "video_url",
        urls.map((video_url) => ({ video_url })),
      );
    });
  return { plan };
}

describe("thumbnails of a captioned video", () => {
  test("pick frames from the video before its captions, made in the run before", async () => {
    const { plan } = await setUp();
    expect(await plan([CAPTIONED, OTHER])).toEqual([{ video_url: RAW }, { video_url: OTHER }]);
  });

  test("a step that doesn't pick frames keeps the captioned video", async () => {
    const { plan } = await setUp();
    expect(await plan([CAPTIONED], "video-trim")).toEqual([{ video_url: CAPTIONED }]);
  });
});
