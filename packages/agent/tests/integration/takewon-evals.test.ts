import { randomUUID } from "node:crypto";
import { Mastra } from "@mastra/core/mastra";
import { InMemoryStore } from "@mastra/core/storage";
import { expectEval } from "@mastra/evals/vitest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { standInDashboard } from "../../evals/stand-in-dashboard";
import { gatesFor, TAKEWON_JOBS } from "../../evals/takewon-jobs";
import { useDashClientForTests } from "../../src/mastra/takewon/convex";
import { forgetSessions, rememberSession } from "../../src/mastra/takewon/session-store";

/**
 * Takewon's eval dataset (evals/takewon-jobs.ts) on every CI run, against the stand-in
 * model (AIMock): each job is run through Mastra's runEvals and scored by the same
 * Quick Checks `pnpm eval` uses on a real model. It proves the dataset, the gates and
 * the tools' wiring; the real-model run measures the model's own choices.
 *
 * The journal check makes sure every hop was answered by the job's own fixture, never by
 * the catch-all, which would answer anything and let a gate pass by luck.
 */

const AIMOCK = "http://127.0.0.1:4010";
const CATCH_ALL = "reference assistant";
const USER = "u-takewon-evals";

type Entry = { response: { status: number; fixture: { response: unknown } | null } };

const dashboard = standInDashboard();
let mastra: Mastra;

beforeAll(async () => {
  useDashClientForTests(() => dashboard.client);
  const { chatAgent } = await import("../../src/mastra/agents/chat");
  mastra = new Mastra({ agents: { chat: chatAgent }, storage: new InMemoryStore() });
}, 60_000);

afterAll(async () => {
  await mastra?.shutdown();
  useDashClientForTests();
  forgetSessions();
});

beforeEach(async () => {
  dashboard.reset();
  forgetSessions();
  await fetch(`${AIMOCK}/__aimock/reset/journal`, { method: "POST" });
});

describe("Takewon's eval dataset on the stand-in model", () => {
  it.each(TAKEWON_JOBS)("$id", async (job) => {
    rememberSession(USER, {
      convexToken: "a-token",
      organizationId: "team_1",
      automationId: job.open ?? null,
    });
    const result = await expectEval({
      target: mastra.getAgent("chat"),
      data: { input: job.input },
      targetOptions: {
        memory: { resource: USER, thread: randomUUID(), options: { generateTitle: false } },
      },
      gates: await gatesFor(job),
    }).toPass();
    expect(result.verdict).toBe("passed");

    expect(dashboard.calls.map((call) => call.name)).toEqual(job.dashboard);
    for (const call of dashboard.calls) expect(call.args.organizationId ?? "team_1").toBe("team_1");

    const journal = (await (await fetch(`${AIMOCK}/__aimock/journal`)).json()) as Entry[];
    expect(journal.length).toBeGreaterThan(0);
    for (const entry of journal) {
      expect(entry.response.fixture, "a hop matched no fixture").not.toBeNull();
      expect(JSON.stringify(entry.response.fixture?.response)).not.toContain(CATCH_ALL);
    }
  });
});
