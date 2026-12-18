import { describe, expect, test } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

import { addPerson, addTeam, backend } from "../test.setup";
import { startRun } from "../lib/runStart";

const FILE = "https://files.example/uploads/interview.mp4";
type Compose = { filters?: { filter: string }[]; outputs: { options: { option: string }[] }[] };

/** A run of Clips for `platform` feeding Follow the speaker (with `follow` as its settings). */
async function clipsThenFollow(
  platform: string,
  follow: Record<string, unknown> = {},
  { backup = false }: { backup?: boolean } = {},
) {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team]);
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
      createdBy: maya.id,
    });
    const automationId = await ctx.db.insert("automations", {
      organizationId: team,
      name: "Interviews",
      enabled: true,
      trigger: { kind: "webhook" },
      nodes: [
        { id: "clips", kind: "clips", input: { platform }, position: { x: 0, y: 0 } },
        {
          id: "follow_1",
          kind: "step",
          stepId: "video-reframe",
          input: follow,
          position: { x: 300, y: 0 },
        },
        ...(backup
          ? [
              {
                id: "blur_1",
                kind: "step" as const,
                stepId: "recipe-blur-fill",
                input: {},
                position: { x: 600, y: 0 },
              },
            ]
          : []),
      ],
      edges: [
        { id: "clips>follow_1", source: "clips", target: "follow_1" },
        ...(backup
          ? [{ id: "follow_1>blur_1", source: "follow_1", target: "blur_1", branch: "failed" }]
          : []),
      ],
      hookToken: "token",
      nextRunAt: null,
      createdBy: maya.id,
      updatedAt: Date.now(),
    });
    const automation = (await ctx.db.get(automationId))!;
    const started = await startRun(ctx, automation, "webhook", { file_url: FILE }, maya.id);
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
  const finish = async (jobId: Id<"jobs">, result: unknown) =>
    t.mutation(internal.automations.jobs.finish, { jobId, ok: true, result, permanent: true });

  // Clips reads the video (its length, then its pauses), then cuts it.
  for (const job of (await stepOf("clips")).jobs) {
    await finish(
      job._id,
      job.stepId === "media-metadata" ? { duration: 150, width: 1920, height: 1080 } : [],
    );
  }
  return { t, stepOf, finish };
}

type Plan = { source: string; start: number; seconds: number }[];

describe("Clips into Follow the speaker", () => {
  test("follows each clip straight from its stretch of the video, one save each", async () => {
    const { stepOf } = await clipsThenFollow("TikTok");
    const cut = await stepOf("clips");
    const plan = cut.step.plan as Plan;
    expect(cut.jobs.length).toBe(plan.length);
    expect(plan.length).toBeGreaterThan(0);
    for (const [index, job] of cut.jobs.entries()) {
      expect(job.stepId).toBe("video-reframe");
      expect(job.input).toMatchObject({
        video_url: FILE,
        aspect: "9:16",
        start: plan[index].start,
        end: plan[index].start + plan[index].seconds,
      });
    }
  });

  test("takes 4:5 for the Instagram feed", async () => {
    const { stepOf } = await clipsThenFollow("Instagram feed");
    expect((await stepOf("clips")).jobs[0]?.input).toMatchObject({ aspect: "4:5" });
  });

  test("keeps a shape that was picked on the Follow the speaker step", async () => {
    const { stepOf } = await clipsThenFollow("TikTok", { aspect: "1:1", follow: "largest_face" });
    expect((await stepOf("clips")).jobs[0]?.input).toMatchObject({
      aspect: "1:1",
      follow: "largest_face",
    });
  });

  test("Follow the speaker hands on the followed clips without working again", async () => {
    const { stepOf, finish } = await clipsThenFollow("TikTok");
    const cut = await stepOf("clips");
    for (const [index, job] of cut.jobs.entries()) {
      await finish(job._id, {
        file_url: `https://files.example/out/followed_${index + 1}.mp4`,
        faces: 2,
        switches: 1,
        start: (cut.step.plan as Plan)[index].start,
        path: [{ time: 0, x: 120 }],
      });
    }
    const done = await stepOf("follow_1");
    expect(done.step.status).toBe("done");
    expect(done.jobs).toHaveLength(0);
    expect(done.step.outputs).toEqual(
      cut.jobs.map((_, index) => `https://files.example/out/followed_${index + 1}.mp4`),
    );
  });

  test("with a way for when following fails, cuts first and follows each cut", async () => {
    const { stepOf, finish } = await clipsThenFollow("TikTok", {}, { backup: true });
    const cut = await stepOf("clips");
    for (const job of cut.jobs) {
      expect(job.stepId).toBe("ffmpeg-compose");
      // No blurred-background reshape: the whole wide picture is kept to follow someone across.
      expect((job.input as Compose).filters).toBeUndefined();
    }
    for (const [index, job] of cut.jobs.entries()) {
      await finish(job._id, [{ file_url: `https://files.example/out/clip_${index + 1}.mp4` }]);
    }
    const follow = await stepOf("follow_1");
    expect(follow.jobs).toHaveLength(cut.jobs.length);
    for (const [index, job] of follow.jobs.entries()) {
      expect(job.stepId).toBe("video-reframe");
      expect(job.input).toMatchObject({
        video_url: `https://files.example/out/clip_${index + 1}.mp4`,
        aspect: "9:16",
      });
      expect(job.input).not.toHaveProperty("start");
    }
  });
});
