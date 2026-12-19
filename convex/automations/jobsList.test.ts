import { describe, expect, test } from "vitest";

import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit } from "../test.toolkit";

/**
 * The Jobs page shows the steps someone ran by hand. A step an automation ran is on its
 * run's page; asked for everything, the Jobs page lists it too, with the run it belongs to.
 */
async function setUp() {
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team], "owner");
  await connectToolkit(t, team, maya.id);
  const ids = await t.run(async (ctx) => {
    const connection = (await ctx.db
      .query("toolkitConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", team))
      .first())!;
    const job = (stepId: string, over: Record<string, unknown> = {}) =>
      ctx.db.insert("jobs", {
        organizationId: team,
        connectionId: connection._id,
        stepId,
        input: {},
        status: "done",
        webhookToken: "w",
        toolkitJobId: stepId,
        outputs: [],
        error: null,
        createdBy: maya.id,
        startedAt: 1,
        finishedAt: 2,
        ...over,
      });
    const automationId = await ctx.db.insert("automations", {
      organizationId: team,
      name: "Weekly clips",
      enabled: true,
      trigger: { kind: "manual" },
      nodes: [],
      edges: [],
      hookToken: "token",
      nextRunAt: null,
      createdBy: maya.id,
      updatedAt: Date.now(),
    });
    const runId = await ctx.db.insert("runs", {
      organizationId: team,
      automationId,
      automationName: "Weekly clips",
      status: "done",
      triggerKind: "manual",
      trigger: {},
      nodes: [],
      edges: [],
      error: null,
      startedBy: null,
      finishedAt: 2,
    });
    const runStepId = await ctx.db.insert("runSteps", {
      runId,
      organizationId: team,
      nodeId: "cut",
      status: "done",
      jobIds: [],
      outputs: [],
      error: null,
      startedAt: 0,
      finishedAt: 0,
    });
    const hand = await job("video-thumbnail");
    const fromRun = await job("video-cut", { runStepId });
    return { hand, fromRun, runId, automationId };
  });
  return { t, team, maya, ...ids };
}

describe("the Jobs page's list", () => {
  test("run by hand leaves out the steps automations ran", async () => {
    const { team, maya, hand } = await setUp();
    const jobs = await maya.as.query(api.automations.jobs.list, {
      organizationId: team,
      show: "hand",
    });
    expect(jobs.map((job) => job._id)).toEqual([hand]);
    expect(jobs[0]).toMatchObject({ madeFor: null, run: null });
  });

  test("everything lists them too, each with its run and automation", async () => {
    const { team, maya, hand, fromRun, runId, automationId } = await setUp();
    const jobs = await maya.as.query(api.automations.jobs.list, {
      organizationId: team,
      show: "all",
    });
    expect(jobs.map((job) => job._id)).toEqual([fromRun, hand]);
    expect(jobs[0]).toMatchObject({
      madeFor: "run",
      run: { runId: runId as Id<"runs">, automationId, automationName: "Weekly clips" },
    });
  });
});
