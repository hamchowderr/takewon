import type { WorkId } from "@convex-dev/workpool";
import { afterEach, describe, expect, test, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { encryptSecret } from "../lib/crypto";

import { STAGE_ERROR } from "./stages";
import { addPerson, addTeam, backend } from "../test.setup";
import { startRun } from "../lib/runStart";

afterEach(() => {
  vi.useRealTimers();
});

// A webhook brings a video in and a step works on it. Nothing is sent anywhere: held
// clocks keep every booked call from running, so each test sets the step up by hand.
async function setUp() {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  process.env.CONNECTIONS_SECRET ??= "a-test-secret-that-is-long-enough-1234";
  process.env.CONVEX_SITE_URL = "https://dash.example";
  const apiKeyCipher = await encryptSecret("toolkit-key");
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team]);
  const runId = await t.run(async (ctx) => {
    await ctx.db.insert("toolkitConnections", {
      organizationId: team,
      baseUrl: "https://toolkit.example",
      apiKeyCipher,
      apiKeyHint: "abcd",
      status: "ok",
      buildNumber: null,
      lastCheckedAt: 0,
      lastError: null,
      createdBy: maya.id,
    });
    const automationId = await ctx.db.insert("automations", {
      organizationId: team,
      name: "Podcast clips",
      enabled: true,
      trigger: { kind: "webhook" },
      nodes: [
        {
          id: "split",
          kind: "step",
          stepId: "video-split",
          input: { splits: [{ start: "00:00:00", end: "00:00:06" }] },
          position: { x: 0, y: 0 },
        },
      ],
      edges: [],
      hookToken: "token",
      nextRunAt: null,
      createdBy: maya.id,
      updatedAt: Date.now(),
    });
    const automation = (await ctx.db.get(automationId))!;
    const started = await startRun(
      ctx,
      automation,
      "webhook",
      { file_url: "https://files.example/in.mp4" },
      maya.id,
    );
    if (!started.ok) throw new Error(started.message);
    return started.runId;
  });
  const look = () =>
    t.run(async (ctx) => {
      const step = (await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", runId))
        .first())!;
      return { run: (await ctx.db.get(runId))!, step };
    });
  /** The step started `ago` back; its job is in `job` state and finished then too. */
  const leave = async (
    ago: number,
    job: Doc<"jobs">["status"],
    more: Partial<Doc<"runSteps">> = {},
  ) => {
    const { step } = await look();
    const at = Date.now() - ago;
    await t.run(async (ctx) => {
      await ctx.db.patch(step._id, { startedAt: at, ...more });
      await ctx.db.patch(step.jobIds[0], {
        status: job,
        finishedAt: job === "done" || job === "failed" ? at : null,
      });
    });
  };
  /** The pool says the step's background work is over, as it does after the last try. */
  const ended = async (
    result: { kind: "success"; returnValue: null } | { kind: "failed"; error: string },
    context: { stage: string | null; retries: number },
  ) => {
    const { step } = await look();
    await t.mutation(internal.automations.stages.ended, {
      workId: "work" as WorkId,
      context: { runStepId: step._id, ...context },
      result,
    });
  };
  return { t, look, leave, ended };
}

const BROKE = {
  kind: "failed" as const,
  error: "Your request timed out performing too many system operations.",
};

describe("background work a step started", () => {
  test("that broke ends its step at once, and the run with it", async () => {
    const { look, leave, ended } = await setUp();
    // The transcript was read, but saving it timed out, so nothing moved the step on.
    await leave(60_000, "done", { stage: "place" });
    await ended(BROKE, { stage: "place", retries: 0 });
    const { run, step } = await look();
    expect(step).toMatchObject({ status: "failed", error: STAGE_ERROR });
    expect(run.status).toBe("failed");
  });

  test("that reported back leaves its step alone", async () => {
    const { look, leave, ended } = await setUp();
    await leave(60_000, "done", { stage: "place" });
    await ended({ kind: "success", returnValue: null }, { stage: "place", retries: 0 });
    expect((await look()).step.status).toBe("running");
  });

  test("leaves a step alone that has moved to another stage since", async () => {
    const { look, leave, ended } = await setUp();
    await leave(60_000, "done", { stage: "render" });
    await ended(BROKE, { stage: "place", retries: 0 });
    expect((await look()).step.status).toBe("running");
  });

  test("leaves a step alone that booked a try of its own", async () => {
    const { look, leave, ended } = await setUp();
    await leave(60_000, "failed", { stage: "pick", retryAt: Date.now() + 60_000, retries: 1 });
    await ended(BROKE, { stage: "pick", retries: 0 });
    expect((await look()).step.status).toBe("running");
  });

  test("leaves a step alone that was tried again since", async () => {
    const { look, leave, ended } = await setUp();
    await leave(60_000, "done", { stage: "pick", retries: 1 });
    await ended(BROKE, { stage: "pick", retries: 0 });
    expect((await look()).step.status).toBe("running");
  });
});
