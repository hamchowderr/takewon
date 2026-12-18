import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { startRun } from "../lib/runStart";
import { AGENT_URL, fakeServers, settled, setUp } from "./looks.testkit";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.AGENT_URL;
  delete process.env.MASTRA_JWT_SECRET;
});

describe("Match A Saved Look in a run", () => {
  test("puts the video into the saved look by name, with plain FFmpeg and no AI", async () => {
    const sent = fakeServers();
    const { t, team, ines } = await setUp();
    const automationId = await t.run(async (ctx) => {
      await ctx.db.insert("teamLooks", {
        organizationId: team,
        name: "Square Bars",
        frame: {
          shape: "square",
          fill: "bars",
          brightness: 0,
          contrast: 1,
          saturation: 1,
          warmth: 0,
        },
        notes: "",
        sourceName: "x.mp4",
        createdBy: ines.id,
        at: 0,
      });
      return await ctx.db.insert("automations", {
        organizationId: team,
        name: "Into the look",
        enabled: true,
        trigger: { kind: "webhook" },
        nodes: [
          {
            id: "look",
            kind: "step",
            stepId: "recipe-saved-look",
            input: { look: "square bars" },
            position: { x: 0, y: 0 },
          },
        ] as never,
        edges: [],
        hookToken: "token",
        nextRunAt: null,
        createdBy: ines.id,
        updatedAt: Date.now(),
      });
    });
    const runId = await t.run(async (ctx) => {
      const automation = (await ctx.db.get(automationId))!;
      const started = await startRun(
        ctx,
        automation,
        "webhook",
        { file_url: "https://files.example/in.mp4" },
        ines.id,
      );
      if (!started.ok) throw new Error(started.message);
      return started.runId as Id<"runs">;
    });
    await settled(t);
    const compose = sent.find((one) => one.url.endsWith("/v1/ffmpeg/compose"))!;
    expect((compose.body.filters as { filter: string }[])[0].filter).toBe(
      "[0:v]scale=1080:1080:force_original_aspect_ratio=decrease,pad=1080:1080:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p[v]",
    );
    expect(sent.some((one) => one.url.startsWith(AGENT_URL))).toBe(false);
    const run = await ines.as.query(api.automations.runs.get, { runId });
    expect(run?.status).toBe("done");
  });

  test("a run names a look the team does not have: the step says so", async () => {
    fakeServers();
    const { t, team, ines } = await setUp();
    const automationId = await t.run(async (ctx) =>
      ctx.db.insert("automations", {
        organizationId: team,
        name: "Into the look",
        enabled: true,
        trigger: { kind: "webhook" },
        nodes: [
          {
            id: "look",
            kind: "step",
            stepId: "recipe-saved-look",
            input: { look: "Gone" },
            position: { x: 0, y: 0 },
          },
        ] as never,
        edges: [],
        hookToken: "token",
        nextRunAt: null,
        createdBy: ines.id,
        updatedAt: Date.now(),
      }),
    );
    const runId = await t.run(async (ctx) => {
      const started = await startRun(
        ctx,
        (await ctx.db.get(automationId))!,
        "webhook",
        { file_url: "https://files.example/in.mp4" },
        ines.id,
      );
      if (!started.ok) throw new Error(started.message);
      return started.runId as Id<"runs">;
    });
    await settled(t);
    const run = await ines.as.query(api.automations.runs.get, { runId });
    expect(JSON.stringify(run)).toContain('There is no saved look called \\"Gone\\".');
  });
});

describe("Match A Saved Look on the Steps page", () => {
  test("a job run by hand gets the team's first look when none is named", async () => {
    const sent = fakeServers();
    const { t, team, ines } = await setUp();
    await t.run(async (ctx) => {
      await ctx.db.insert("teamLooks", {
        organizationId: team,
        name: "Wide Warm",
        frame: {
          shape: "wide",
          fill: "crop",
          brightness: 0,
          contrast: 1,
          saturation: 1,
          warmth: 1,
        },
        notes: "",
        sourceName: "x.mp4",
        createdBy: ines.id,
        at: 0,
      });
    });
    await ines.as.mutation(api.automations.jobs.run, {
      organizationId: team,
      stepId: "recipe-saved-look",
      input: { video_url: "https://files.example/in.mp4", look: "" },
    });
    await settled(t);
    const compose = sent.find((one) => one.url.endsWith("/v1/ffmpeg/compose"))!;
    expect((compose.body.filters as { filter: string }[])[0].filter).toBe(
      "[0:v]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,colorbalance=rm=0.15:bm=-0.15,setsar=1,format=yuv420p[v]",
    );
  });

  test("a looks kit of Takewon's own can be named when the team has no look by that name", async () => {
    const sent = fakeServers();
    const { t, team, ines } = await setUp();
    await ines.as.mutation(api.automations.jobs.run, {
      organizationId: team,
      stepId: "recipe-saved-look",
      input: { video_url: "https://files.example/in.mp4", look: "moody film", shape: "wide" },
    });
    await settled(t);
    const compose = sent.find((one) => one.url.endsWith("/v1/ffmpeg/compose"))!;
    expect((compose.body.filters as { filter: string }[])[0].filter).toBe(
      "[0:v]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,eq=brightness=-0.06:contrast=1.15:saturation=0.8,colorbalance=rm=-0.03:bm=0.03,setsar=1,format=yuv420p[v]",
    );
  });
});

describe("the agent's brief", () => {
  test("names the team's saved looks, so the agent can pick one in the step", async () => {
    fakeServers();
    const { t, team, ines, maya } = await setUp();
    await t.run(async (ctx) => {
      await ctx.db.insert("teamLooks", {
        organizationId: team,
        name: "Cafe Reels",
        frame: {
          shape: "vertical",
          fill: "blur",
          brightness: 0,
          contrast: 1.2,
          saturation: 1,
          warmth: 0,
        },
        shotSeconds: 2.5,
        notes: "",
        sourceName: "x.mp4",
        createdBy: ines.id,
        at: 0,
      });
    });
    const brief = await maya.as.query(api.team.teamSettings.agentBrief, { organizationId: team });
    expect(brief.text).toContain(
      "- Cafe Reels: Vertical, a blurred copy behind, punchier, a new shot every 2.5 seconds",
    );
  });
});
