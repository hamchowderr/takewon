import { afterEach, describe, expect, test, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { enqueueJob, pump, waitReason } from "../lib/queue";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit } from "../test.toolkit";

/**
 * Found on 2026-12-17: an automation run again on a talk it had already transcribed sent
 * its Transcribe step to the toolkit again (1 min 11 s; a third run 3 min). A Transcribe job
 * on a file the team already transcribed with the same settings now takes that result.
 */
const TALK = "https://r2.example/test-bucket/teams/t/uploads/talk.mp4";
const TRANSCRIPT = { text: "Pick one niche and go deep.", srt_url: "https://r2.example/x.srt" };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function setUp() {
  const t = backend();
  const salt = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [salt], "owner");
  await connectToolkit(t, salt, maya.id);
  const transcribe = (input: Record<string, unknown>, organizationId = salt) =>
    t.run(async (ctx) => {
      const queued = await enqueueJob(ctx, {
        organizationId,
        stepId: "media-transcribe",
        input,
        createdBy: maya.id,
      });
      if (!queued.ok) throw new Error(queued.message);
      return queued.jobId;
    });
  const job = (id: Id<"jobs">) => t.run(async (ctx) => (await ctx.db.get(id))!);
  // The first transcript, as the toolkit sends it back.
  const first = await transcribe({ media_url: `${TALK}?X-Amz-Signature=first`, language: "en" });
  await t.mutation(internal.automations.jobs.finish, {
    jobId: first,
    ok: true,
    result: TRANSCRIPT,
  });
  return { t, salt, maya, transcribe, job, first };
}

describe("a Transcribe job on a file already transcribed", () => {
  test("takes the earlier transcript and sends nothing to the toolkit", async () => {
    vi.useFakeTimers();
    const toolkit = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", toolkit);
    const { t, transcribe, job, first } = await setUp();
    // A fresh signed link to the same file, with the same settings.
    const again = await transcribe({ media_url: `${TALK}?X-Amz-Signature=second`, language: "en" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const reused = await job(again);
    expect(reused.reusedFrom).toBe(first);
    expect(reused.status).toBe("done");
    expect(reused.result).toEqual(TRANSCRIPT);
    expect(reused.outputs).toEqual(["https://r2.example/x.srt"]);
    expect(toolkit).not.toHaveBeenCalled();
  });

  test("gives back its place in the team's queue, so later jobs are not held up", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}")),
    );
    const { t, salt, maya, job } = await setUp();
    // One job at a time, as a team on the shared toolkit has: a place kept would block it.
    await t.run((ctx) =>
      ctx.db.insert("teamSettings", { organizationId: salt, maxParallelJobs: 1 }),
    );
    const again = await t.run(async (ctx) => {
      const queued = await enqueueJob(ctx, {
        organizationId: salt,
        stepId: "media-transcribe",
        input: { media_url: `${TALK}?X-Amz-Signature=f`, language: "en" },
        createdBy: maya.id,
      });
      if (!queued.ok) throw new Error(queued.message);
      // As a run starting a step does: the job is put in line in the same mutation.
      await pump(ctx, salt);
      return queued.jobId;
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const reused = await job(again);
    expect(reused.status).toBe("done");
    expect(reused.queueItemId).toBeUndefined();
    expect(await t.run((ctx) => waitReason(ctx, salt))).toBeNull();
  });

  test("in another language is transcribed again", async () => {
    const { transcribe, job } = await setUp();
    const spanish = await transcribe({ media_url: `${TALK}?X-Amz-Signature=b`, language: "es" });
    const sent = await job(spanish);
    expect(sent.reusedFrom).toBeUndefined();
    expect(sent.status).toBe("queued");
  });

  test("is transcribed again once the clean-up has looked at the earlier files", async () => {
    const { t, transcribe, job, first } = await setUp();
    await t.run((ctx) => ctx.db.patch(first, { outputsClearedAt: Date.now() }));
    const again = await transcribe({ media_url: `${TALK}?X-Amz-Signature=c`, language: "en" });
    expect((await job(again)).status).toBe("queued");
  });

  test("of another team is never reused", async () => {
    const { t, maya, transcribe, job } = await setUp();
    const pine = await addTeam(t, "Pine Studio");
    await connectToolkit(t, pine, maya.id);
    const theirs = await transcribe(
      { media_url: `${TALK}?X-Amz-Signature=d`, language: "en" },
      pine,
    );
    expect((await job(theirs)).reusedFrom).toBeUndefined();
  });
});

describe("jobs finished before transcripts were reused", () => {
  test("get their key, so their file is not transcribed again", async () => {
    vi.useFakeTimers();
    const { t, transcribe, job, first } = await setUp();
    // As the job was saved before: no key.
    await t.run((ctx) => ctx.db.patch(first, { reuseKey: undefined }));
    await t.mutation(internal.automations.knownResults.addKeys, {
      paginationOpts: { numItems: 1, cursor: null },
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await job(first)).reuseKey).toMatch(/^[0-9a-f]{64}$/);
    const again = await transcribe({ media_url: `${TALK}?X-Amz-Signature=e`, language: "en" });
    expect((await job(again)).reusedFrom).toBe(first);
  });
});
