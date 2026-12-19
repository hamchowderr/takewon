import { getStep, HOOK_TITLE_STEP } from "@takewon/step-catalog";
import { describe, expect, test } from "vitest";
import type { Doc, Id } from "../_generated/dataModel";
import { clipTitlesByFile, withClipInputs } from "../lib/clipTitles";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit } from "../test.toolkit";

const SOURCE = "https://s3.example.com/media/uploads/old-talk.mp4";
const clip = (n: number) => `https://s3.example.com/media/cut_${n}.mp4`;
const followed = (n: number) => `https://s3.example.com/media/cut_${n}_followed.mp4`;
const captioned = (n: number) => `https://s3.example.com/media/cut_${n}_captioned.mp4`;
const TITLES = ["Pre-sold $80K before building it", "Why niches beat generalists"];

/**
 * A run of Old Talk To Posts part way: Best Moments cut two clips (each its own job, in
 * the order of its moments), Follow the speaker and Add captions made a file from each.
 */
async function run() {
  const t = backend();
  const teamId = await addTeam(t, "Clear Path Coaching");
  const owner = await addPerson(t, "Ada Okafor", [teamId], "owner");
  const connectionId = await connectToolkit(t, teamId, owner.id);
  const byNode = await t.run(async (ctx) => {
    const runId = await ctx.db.insert("runs", {
      organizationId: teamId,
      automationId: await ctx.db.insert("automations", {
        organizationId: teamId,
        name: "Old Talk To Posts",
        enabled: true,
        trigger: { kind: "upload", fileType: "video" },
        nodes: [],
        edges: [],
        hookToken: "token",
        nextRunAt: null,
        createdBy: owner.id,
        updatedAt: Date.now(),
      }),
      automationName: "Old Talk To Posts",
      status: "running",
      triggerKind: "upload",
      trigger: { file_url: SOURCE, file_name: "old-talk.mp4" },
      nodes: [],
      edges: [],
      error: null,
      startedBy: null,
      finishedAt: null,
    });
    const jobIds: Id<"jobs">[] = [];
    for (const n of [0, 1]) {
      jobIds.push(
        await ctx.db.insert("jobs", {
          organizationId: teamId,
          connectionId,
          stepId: "ffmpeg-compose",
          input: {},
          status: "done",
          toolkitJobId: null,
          startedAt: null,
          finishedAt: null,
          webhookToken: "token",
          outputs: [clip(n)],
          error: null,
          createdBy: "run",
        }),
      );
    }
    const base = {
      runId,
      organizationId: teamId,
      status: "done" as const,
      error: null,
      startedAt: 0,
      finishedAt: 0,
    };
    const made = (nodeId: string, url: (n: number) => string, from: (n: number) => string) => ({
      ...base,
      nodeId,
      jobIds: [],
      outputs: [url(0), url(1)],
      items: [0, 1].map((n) => ({
        url: url(n),
        from: from(n),
        source: SOURCE,
        kind: "video" as const,
      })),
    });
    const ids = {
      moments_1: await ctx.db.insert("runSteps", {
        ...made("moments_1", clip, () => SOURCE),
        jobIds,
        moments: TITLES.map((title, n) => ({
          source: SOURCE,
          start: n * 60,
          end: n * 60 + 40,
          title,
          why: "A clear claim with a number.",
          text: "…",
        })),
      }),
      follow_1: await ctx.db.insert("runSteps", made("follow_1", followed, clip)),
      caption_1: await ctx.db.insert("runSteps", made("caption_1", captioned, followed)),
    };
    const steps = new Map<string, Doc<"runSteps">>();
    for (const [nodeId, id] of Object.entries(ids)) steps.set(nodeId, (await ctx.db.get(id))!);
    return [...steps.entries()];
  });
  return { t, byNode: new Map(byNode) };
}

describe("a clip's own title for steps that write it", () => {
  test("every file a clip became carries the title Best Moments gave that clip", async () => {
    const { t, byNode } = await run();
    const titles = new Map(
      Object.entries(
        await t.run(async (ctx) => Object.fromEntries(await clipTitlesByFile(ctx, byNode))),
      ),
    );
    expect(titles.get(clip(0))).toBe(TITLES[0]);
    expect(titles.get(followed(1))).toBe(TITLES[1]);
    expect(titles.get(captioned(0))).toBe(TITLES[0]);
    expect(titles.get(captioned(1))).toBe(TITLES[1]);
    expect(titles.has(SOURCE)).toBe(false);
  });

  test("Hook Title At The Start gets each clip's title unless one was typed", async () => {
    const { t, byNode } = await run();
    const step = getStep(HOOK_TITLE_STEP)!;
    const planned = [0, 1].map((n) => ({ video_url: captioned(n), file_name: "old-talk.mp4" }));
    const filled = await t.run((ctx) =>
      withClipInputs(ctx, step, {}, byNode, "video_url", planned),
    );
    expect(filled.map((one) => one.title)).toEqual(TITLES);

    const typed = await t.run((ctx) =>
      withClipInputs(ctx, step, { title: "Watch this" }, byNode, "video_url", planned),
    );
    expect(typed.map((one) => one.title)).toEqual([undefined, undefined]);
  });

  test("a file no clip was cut from keeps its settings, so the run's file name is used", async () => {
    const { t, byNode } = await run();
    const step = getStep(HOOK_TITLE_STEP)!;
    const planned = [{ video_url: SOURCE, file_name: "old-talk.mp4" }];
    const filled = await t.run((ctx) =>
      withClipInputs(ctx, step, {}, byNode, "video_url", planned),
    );
    expect(filled).toEqual(planned);
  });
});
