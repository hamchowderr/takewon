import { describe, expect, test } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

import { addPerson, addTeam, backend } from "../test.setup";
import { startRun } from "../lib/runStart";

const FILE = "https://files.example/uploads/podcast.mp4";
type Compose = { filters?: { filter: string }[] };
type Plan = { source: string; start: number; seconds: number }[];

/**
 * A run of Clips for TikTok handing its clips to Caption video (with `caption` as its
 * settings), through Follow the speaker when `follow` is set. The upload's words are known
 * unless `words` is false.
 */
async function clipsThenCaption({
  follow = false,
  caption = {},
  words = true,
}: { follow?: boolean; caption?: Record<string, unknown>; words?: boolean } = {}) {
  const t = backend();
  const team = await addTeam(t, "Long Table");
  const ana = await addPerson(t, "Ana Reyes", [team]);
  const runId = await t.run(async (ctx) => {
    await ctx.db.insert("toolkitConnections", {
      organizationId: team,
      baseUrl: "https://toolkit.example",
      apiKeyCipher: "x",
      apiKeyHint: "abcd",
      status: "ok",
      buildNumber: null,
      lastCheckedAt: 0,
      lastError: null,
      createdBy: ana.id,
    });
    if (words) {
      await ctx.db.insert("spokenWords", {
        organizationId: team,
        source: FILE,
        duration: 150,
        words: Array.from({ length: 150 }, (_, second) => ({
          t: `word${second}`,
          s: second,
          e: second + 0.5,
        })),
      });
    }
    const automationId = await ctx.db.insert("automations", {
      organizationId: team,
      name: "Podcast clips",
      enabled: true,
      trigger: { kind: "webhook" },
      nodes: [
        { id: "clips", kind: "clips", input: { platform: "TikTok" }, position: { x: 0, y: 0 } },
        ...(follow
          ? [
              {
                id: "follow_1",
                kind: "step" as const,
                stepId: "video-reframe",
                input: {},
                position: { x: 300, y: 0 },
              },
            ]
          : []),
        {
          id: "caption_1",
          kind: "step",
          stepId: "video-caption",
          input: caption,
          position: { x: 600, y: 0 },
        },
      ],
      edges: follow
        ? [
            { id: "clips>follow_1", source: "clips", target: "follow_1" },
            { id: "follow_1>caption_1", source: "follow_1", target: "caption_1" },
          ]
        : [{ id: "clips>caption_1", source: "clips", target: "caption_1" }],
      hookToken: "token",
      nextRunAt: null,
      createdBy: ana.id,
      updatedAt: Date.now(),
    });
    const automation = (await ctx.db.get(automationId))!;
    const started = await startRun(ctx, automation, "webhook", { file_url: FILE }, ana.id);
    if (!started.ok) throw new Error(started.message);
    return started.runId;
  });
  const stepOf = (nodeId: string) =>
    t.run(async (ctx) => {
      const step = (await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", runId))
        .filter((q) => q.eq(q.field("nodeId"), nodeId))
        .first())!;
      const jobs = await Promise.all(step.jobIds.map((id) => ctx.db.get(id)));
      return { step, jobs: jobs.filter((job) => job !== null) };
    });
  const finish = async (jobId: Id<"jobs">, result: unknown, ok = true) =>
    t.mutation(internal.automations.jobs.finish, {
      jobId,
      ok,
      result,
      permanent: true,
      ...(ok ? {} : { error: "The toolkit refused the words." }),
    });

  // Clips reads the video (its length, then its pauses).
  for (const job of (await stepOf("clips")).jobs) {
    await finish(
      job._id,
      job.stepId === "media-metadata" ? { duration: 150, width: 1920, height: 1080 } : [],
    );
  }
  return { stepOf, finish };
}

/** Finishes the "words" stage: one caption file per clip. */
async function writeCaptionFiles({ stepOf, finish }: Awaited<ReturnType<typeof clipsThenCaption>>) {
  const words = await stepOf("clips");
  for (const [index, job] of words.jobs.entries()) {
    await finish(job._id, { file_url: `https://files.example/out/clip_${index + 1}.ass` });
  }
  return words;
}

describe("Clips into Caption video, burned in as each clip is saved", () => {
  test("writes each clip's caption file from its stretch of the upload's words", async () => {
    const { stepOf } = await clipsThenCaption();
    const words = await stepOf("clips");
    const plan = words.step.plan as Plan;
    expect(words.step.stage).toBe("words");
    expect(words.jobs).toHaveLength(plan.length);
    for (const [index, job] of words.jobs.entries()) {
      expect(job.stepId).toBe("media-generate-ass");
      const input = job.input as {
        canvas_width: number;
        canvas_height: number;
        segments: { words: { start: number }[] }[];
      };
      // Drawn for the clip's own picture, timed from the clip's own start.
      expect(input).toMatchObject({ canvas_width: 1080, canvas_height: 1920 });
      const first = input.segments[0].words[0];
      expect(first.start).toBeGreaterThanOrEqual(0);
      expect(first.start).toBeLessThan(1);
      expect(plan[index].seconds).toBeGreaterThan(0);
    }
  });

  test("saves each clip once with its captions, and Caption video hands them on", async () => {
    const setup = await clipsThenCaption();
    const { stepOf, finish } = setup;
    await writeCaptionFiles(setup);
    const cut = await stepOf("clips");
    expect(cut.step.stage).toBe("cut");
    expect(cut.step.doneFor).toEqual(["caption_1"]);
    for (const [index, job] of cut.jobs.entries()) {
      expect(job.stepId).toBe("ffmpeg-compose");
      expect((job.input as Compose).filters?.at(-1)?.filter).toContain(
        `ass='https://files.example/out/clip_${index + 1}.ass'`,
      );
    }
    for (const [index, job] of cut.jobs.entries()) {
      await finish(job._id, [{ file_url: `https://files.example/out/clip_${index + 1}.mp4` }]);
    }
    const caption = await stepOf("caption_1");
    expect(caption.step.status).toBe("done");
    expect(caption.jobs).toHaveLength(0);
    expect(caption.step.outputs).toEqual(
      cut.jobs.map((_, index) => `https://files.example/out/clip_${index + 1}.mp4`),
    );
  });

  test("with Follow the speaker between, each clip is followed and captioned in one save", async () => {
    const setup = await clipsThenCaption({ follow: true });
    const { stepOf, finish } = setup;
    const words = await writeCaptionFiles(setup);
    expect(words.jobs[0].input).toMatchObject({ canvas_width: 1080, canvas_height: 1920 });
    const cut = await stepOf("clips");
    const plan = cut.step.plan as Plan;
    expect(cut.step.doneFor).toEqual(["follow_1", "caption_1"]);
    for (const [index, job] of cut.jobs.entries()) {
      expect(job.stepId).toBe("video-reframe");
      expect(job.input).toMatchObject({
        video_url: FILE,
        aspect: "9:16",
        start: plan[index].start,
        subtitles_url: `https://files.example/out/clip_${index + 1}.ass`,
      });
    }
    for (const [index, job] of cut.jobs.entries()) {
      await finish(job._id, {
        file_url: `https://files.example/out/followed_${index + 1}.mp4`,
        start: plan[index].start,
        path: [{ time: 0, x: 120 }],
      });
    }
    for (const nodeId of ["follow_1", "caption_1"]) {
      const passed = await stepOf(nodeId);
      expect(passed.step.status).toBe("done");
      expect(passed.jobs).toHaveLength(0);
    }
    expect((await stepOf("caption_1")).step.outputs).toEqual(
      cut.jobs.map((_, index) => `https://files.example/out/followed_${index + 1}.mp4`),
    );
  });

  test("a caption file that can't be made leaves the captions to Caption video", async () => {
    const { stepOf, finish } = await clipsThenCaption();
    for (const job of (await stepOf("clips")).jobs) {
      await finish(job._id, null, false);
    }
    const cut = await stepOf("clips");
    expect(cut.step.stage).toBe("cut");
    expect(cut.step.doneFor).toBeUndefined();
    for (const job of cut.jobs) {
      expect(JSON.stringify(job.input)).not.toContain("ass=");
    }
  });

  test("leaves the captions to Caption video when the words aren't known or it hears another language", async () => {
    for (const setup of [{ words: false }, { caption: { language: "es" } }]) {
      const { stepOf } = await clipsThenCaption(setup);
      const cut = await stepOf("clips");
      expect(cut.step.stage).toBe("cut");
      expect(cut.step.doneFor).toBeUndefined();
      expect(cut.jobs.every((job) => job.stepId === "ffmpeg-compose")).toBe(true);
    }
  });
});
