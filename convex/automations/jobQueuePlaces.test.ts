import { describe, expect, test, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { addPerson, addTeam, backend } from "../test.setup";

// Found on preview (17 Dec): three Transcribe jobs ended, but the release of their places
// in the toolkit queue was lost, so the team sat at its limit of jobs at once and every
// later job waited for hours. The check every minute now frees such places.
describe("a place in the toolkit queue", () => {
  async function team() {
    const t = backend();
    const organizationId = await addTeam(t, "Salt House");
    const maya = await addPerson(t, "Maya Ortiz", [organizationId]);
    const job = async (status: "running" | "queued", extra: Record<string, unknown> = {}) =>
      await t.run(async (ctx) => {
        const connection = await ctx.db
          .query("toolkitConnections")
          .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
          .first();
        return await ctx.db.insert("jobs", {
          organizationId,
          connectionId: connection!._id,
          stepId: "media-metadata",
          input: { media_url: "https://files.example/a.mp4" },
          status,
          webhookToken: "token",
          toolkitJobId: null,
          outputs: [],
          error: null,
          createdBy: maya.id,
          startedAt: null,
          finishedAt: null,
          ...extra,
        });
      });
    await t.run(async (ctx) => {
      await ctx.db.insert("toolkitConnections", {
        organizationId,
        baseUrl: "https://toolkit.example",
        apiKeyCipher: "x",
        apiKeyHint: "abcd",
        status: "ok",
        buildNumber: null,
        lastCheckedAt: 0,
        lastError: null,
        createdBy: maya.id,
      });
      await ctx.db.insert("teamSettings", { organizationId, maxParallelJobs: 1 });
    });
    // One job at the toolkit holding the team's only place, one waiting behind it.
    const running = await job("running", { dispatchedAt: 1 });
    const waiting = await job("queued");
    await t.mutation(internal.automations.jobs.pumpTeam, { organizationId });
    const read = (jobId: Id<"jobs">) => t.run(async (ctx) => (await ctx.db.get(jobId))!);
    return { t, running, waiting, read };
  }

  test("held by a job that ended without its release is freed within one check", async () => {
    vi.useFakeTimers();
    try {
      const { t, running, waiting, read } = await team();
      expect((await read(running)).queueItemId).toBeTypeOf("string");
      expect((await read(waiting)).dispatchedAt).toBeUndefined();
      // The job ends, and the release that should follow is lost.
      await t.run((ctx) => ctx.db.patch(running, { status: "done", finishedAt: Date.now() }));

      await t.mutation(internal.automations.jobs.freePlaces, {});

      expect((await read(running)).queueItemId).toBeUndefined();
      expect((await read(waiting)).dispatchedAt).toBeTypeOf("number");
    } finally {
      vi.useRealTimers();
    }
  });

  test("held by a failed job is freed the same way", async () => {
    vi.useFakeTimers();
    try {
      const { t, running, waiting, read } = await team();
      await t.run((ctx) => ctx.db.patch(running, { status: "failed", finishedAt: Date.now() }));
      await t.mutation(internal.automations.jobs.freePlaces, {});
      expect((await read(waiting)).dispatchedAt).toBeTypeOf("number");
    } finally {
      vi.useRealTimers();
    }
  });

  test("held by a job that no longer exists is freed", async () => {
    vi.useFakeTimers();
    try {
      const { t, running, waiting, read } = await team();
      await t.run((ctx) => ctx.db.delete(running));
      await t.mutation(internal.automations.jobs.freePlaces, {});
      expect((await read(waiting)).dispatchedAt).toBeTypeOf("number");
    } finally {
      vi.useRealTimers();
    }
  });

  test("held by a job still at the toolkit is kept", async () => {
    vi.useFakeTimers();
    try {
      const { t, running, waiting, read } = await team();
      await t.mutation(internal.automations.jobs.freePlaces, {});
      expect((await read(running)).queueItemId).toBeTypeOf("string");
      expect((await read(waiting)).dispatchedAt).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  test("is freed when its job ends even if putting new jobs in line fails", async () => {
    vi.useFakeTimers();
    try {
      const { t, running, waiting, read } = await team();
      await t.mutation(internal.automations.jobs.finish, { jobId: running, ok: true, result: 1 });
      const names = (
        await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())
      ).map((one) => one.name);
      // The release is its own mutation, apart from the team's pump.
      expect(names).toContain("automations/jobs:releasePlace");
      expect(names).toContain("automations/jobs:pumpTeam");
      await t.mutation(internal.automations.jobs.releasePlace, { jobId: running });
      expect((await read(waiting)).dispatchedAt).toBeTypeOf("number");
    } finally {
      vi.useRealTimers();
    }
  });
});
