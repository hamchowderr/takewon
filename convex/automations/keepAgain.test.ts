import { afterEach, describe, expect, test, vi } from "vitest";

import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { KEEP_AGAIN_AFTER_MS, KEEP_TRIES } from "./keepAgain";
import { isCopyName } from "../lib/keptCopies";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit, fakeToolkitStorage } from "../test.toolkit";

/**
 * Keeping a finished run's files is one action. When the backend restarts in the middle of
 * it, a sweep starts it again, and the second try uses the copies the first one made.
 */
let toolkit: ReturnType<typeof fakeToolkitStorage> | null = null;
afterEach(() => {
  toolkit?.restore();
  vi.useRealTimers();
});

const LINK = "https://r2.example/test-bucket";
const JOB = "ca4934e3-5b1f-4c3e-9a77-0d2f1b6e8a10";

async function finishedRun() {
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  toolkit = fakeToolkitStorage();
  const t = backend();
  const salt = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [salt], "owner");
  await connectToolkit(t, salt, maya.id);
  const runId = await t.run(async (ctx) => {
    const automationId = await ctx.db.insert("automations", {
      organizationId: salt,
      name: "Shorts",
      enabled: true,
      trigger: { kind: "upload", fileType: "video" },
      nodes: [],
      edges: [],
      hookToken: "token",
      nextRunAt: null,
      createdBy: maya.id,
      updatedAt: Date.now(),
    });
    const at = { x: 0, y: 0 };
    const runId = await ctx.db.insert("runs", {
      organizationId: salt,
      automationId,
      automationName: "Shorts",
      status: "done",
      triggerKind: "upload",
      trigger: { file_url: `${LINK}/teams/${salt}/uploads/x/space.mp4`, file_name: "space.mp4" },
      nodes: [
        { id: "cut", kind: "step", stepId: "video-split", input: {}, position: at },
        { id: "caps", kind: "step", stepId: "video-caption", input: {}, position: at },
      ],
      edges: [{ id: "e1", source: "cut", target: "caps" }],
      error: null,
      startedBy: null,
      finishedAt: Date.now(),
      keepPending: true,
      keepTriedAt: Date.now(),
    });
    const step = (nodeId: string, outputs: string[]) =>
      ctx.db.insert("runSteps", {
        runId,
        organizationId: salt,
        nodeId,
        status: "done",
        jobIds: [],
        outputs,
        error: null,
        startedAt: 0,
        finishedAt: 0,
      });
    await step("cut", [`${LINK}/${JOB}_output_0.mp4`]);
    await step("caps", [`${LINK}/${JOB}_captioned.mp4`, `${LINK}/${JOB}_captioned_2.mp4`]);
    return runId;
  });
  toolkit.put(`${JOB}_output_0.mp4`, 100);
  toolkit.put(`${JOB}_captioned.mp4`, 200);
  toolkit.put(`${JOB}_captioned_2.mp4`, 300);
  return { t, salt, runId, toolkit };
}

const libraryItems = (t: ReturnType<typeof backend>, runId: Id<"runs">) =>
  t.run(async (ctx) =>
    (await ctx.db.query("libraryItems").collect()).filter((item) => item.runId === runId),
  );

describe("a keep the backend cut off", () => {
  test("is started again by the sweep and its files reach the Library", async () => {
    vi.useFakeTimers();
    const { t, runId } = await finishedRun();
    // Nothing kept, and the keep that started is long gone.
    vi.advanceTimersByTime(KEEP_AGAIN_AFTER_MS + 1000);
    await t.mutation(internal.automations.keepAgain.sweep, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const run = await t.run((ctx) => ctx.db.get(runId));
    expect(run?.keepPending).toBeUndefined();
    expect(run?.keepTries).toBe(1);
    expect(run?.keptLinks).toHaveLength(2);
    expect(await libraryItems(t, runId)).toHaveLength(2);
  });

  test("a keep still within its time is left alone", async () => {
    const { t, runId } = await finishedRun();
    await t.mutation(internal.automations.keepAgain.sweep, {});
    expect((await t.run((ctx) => ctx.db.get(runId)))?.keepTries).toBeUndefined();
  });

  test("started again on a partly copied run, it makes no (2) copies", async () => {
    const { t, salt, runId, toolkit } = await finishedRun();
    // The first try copied one of the two files, then the backend restarted.
    toolkit.put(`teams/${salt}/Finished/Shorts/Space captioned 1.mp4`, 200);
    const kept = await t.action(internal.library.files.keepFinished, { runId, again: true });
    expect(kept.sort()).toEqual([
      "Finished/Shorts/Space captioned 1.mp4",
      "Finished/Shorts/Space captioned 2.mp4",
    ]);
    const finished = [...toolkit.files.keys()].filter((key) => key.includes("/Finished/"));
    expect(finished.sort()).toEqual([
      `teams/${salt}/Finished/Shorts/Space captioned 1.mp4`,
      `teams/${salt}/Finished/Shorts/Space captioned 2.mp4`,
    ]);
    // The copy the first try made is used, not copied again.
    expect(
      toolkit.calls.filter(
        (call) => call.request === "copy" && call.body.source === `${JOB}_captioned.mp4`,
      ),
    ).toEqual([]);
    expect(await libraryItems(t, runId)).toHaveLength(2);
  });

  test("a different file with the same name is not taken for the copy", async () => {
    const { t, salt, runId, toolkit } = await finishedRun();
    // An earlier run's file of another size has the name already.
    toolkit.put(`teams/${salt}/Finished/Shorts/Space captioned 1.mp4`, 999);
    const kept = await t.action(internal.library.files.keepFinished, { runId, again: true });
    expect(kept).toContain("Finished/Shorts/Space captioned 1 (2).mp4");
    expect(toolkit.files.get(`teams/${salt}/Finished/Shorts/Space captioned 1.mp4`)?.size).toBe(
      999,
    );
  });

  test("gives up after a few tries", async () => {
    vi.useFakeTimers();
    const { t, runId } = await finishedRun();
    await t.run((ctx) => ctx.db.patch(runId, { keepTries: KEEP_TRIES }));
    vi.advanceTimersByTime(KEEP_AGAIN_AFTER_MS + 1000);
    await t.mutation(internal.automations.keepAgain.sweep, {});
    const run = await t.run((ctx) => ctx.db.get(runId));
    expect(run?.keepPending).toBeUndefined();
    expect(run?.keepTries).toBe(KEEP_TRIES);
  });

  test("a run with nothing to keep is not looked at again", async () => {
    const { t, runId } = await finishedRun();
    await t.run(async (ctx) => {
      for (const step of await ctx.db.query("runSteps").collect()) {
        await ctx.db.patch(step._id, { outputs: [] });
      }
    });
    expect(await t.action(internal.library.files.keepFinished, { runId })).toEqual([]);
    expect((await t.run((ctx) => ctx.db.get(runId)))?.keepPending).toBeUndefined();
  });
});

describe("names a copy can have", () => {
  test("the name itself or a free name made from it", () => {
    expect(isCopyName("Clip.mp4", "Clip.mp4")).toBe(true);
    expect(isCopyName("Clip (2).mp4", "Clip.mp4")).toBe(true);
    expect(isCopyName("Clip (12).mp4", "Clip.mp4")).toBe(true);
    expect(isCopyName("Clip (x).mp4", "Clip.mp4")).toBe(false);
    expect(isCopyName("Clip 2.mp4", "Clip.mp4")).toBe(false);
    expect(isCopyName("Other.mp4", "Clip.mp4")).toBe(false);
  });
});
