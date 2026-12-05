import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createAutomationMemory } from "../../src/mastra/lib/memory";
import { stepMemory } from "../../src/mastra/takewon/agent-step";
import { createTakewonRoutes } from "../../src/mastra/takewon/routes";
import { ctx, find } from "../helpers/route-harness";

/**
 * An Agent step's memory for its automation (dash-wvdl.7). The model is the stand-in
 * (AIMock); memory is the real Memory on the shared libSQL store, with local embeddings, so
 * this costs nothing. Fresh team and automation ids per test keep earlier runs out.
 */

const route = find(createTakewonRoutes(), "/takewon/agent-step", "POST");
const PROMPT = "AGENT STEP TEST: write a post for the clip";

function request(memory?: { automation: string; write: boolean }, organizationId?: string) {
  return {
    team: "Ruiz Studio",
    automation: "LinkedIn Post From A Talk",
    step: "Choose and write",
    prompt: PROMPT,
    answer: "fields",
    fields: [
      { name: "post", description: "The LinkedIn post", type: "text" },
      { name: "score", description: "How strong the clip is, 1 to 10", type: "number" },
    ],
    maxRounds: 10,
    context: {
      now: "Wednesday 2 December 2026, 1:20 PM",
      timeZone: "America/Los_Angeles",
      forWhom: "Ruiz Studio (the team's own brand)",
      files: [],
    },
    ...(memory ? { memory } : {}),
    ...(organizationId ? { organizationId } : {}),
  };
}

async function runStep(body: unknown) {
  const { c, captured } = ctx({ resourceId: "u1", body });
  await route.handler(c);
  expect(captured.status).toBe(200);
}

/** The messages kept for one automation, found by searching its memory for the job. */
async function kept(team: string, automation: string) {
  const memory = createAutomationMemory();
  const where = stepMemory({ memory: { automation, write: false } }, team);
  if (!where) throw new Error("no memory");
  const thread = typeof where.thread === "string" ? where.thread : where.thread.id;
  if (!(await memory.getThreadById({ threadId: thread }))) return "";
  const { messages } = await memory.recall({
    threadId: thread,
    resourceId: where.resource,
    threadConfig: { lastMessages: 20 },
  });
  return messages.length ? JSON.stringify(messages) : "";
}

/** Everything sent to the model while `work` runs, as one string. */
async function sentWhile(work: () => Promise<void>) {
  const sent: string[] = [];
  const realFetch = globalThis.fetch;
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (typeof init?.body === "string") sent.push(init.body);
    return realFetch(input, init);
  });
  try {
    await work();
  } finally {
    spy.mockRestore();
  }
  expect(sent.length).toBeGreaterThan(0);
  return sent.join("\n");
}

describe("which memory a run uses", () => {
  it("has none unless the step's memory is on and the team is known", () => {
    expect(stepMemory({}, "team_1")).toBeUndefined();
    expect(stepMemory({ memory: { automation: "a1", write: true } }, undefined)).toBeUndefined();
  });

  it("keeps one memory per automation of one team, apart from people and chats", () => {
    const one = stepMemory({ memory: { automation: "a1", write: true } }, "team_1");
    expect(one).toEqual({
      resource: "automation:team_1:a1",
      thread: "automation:team_1:a1:runs",
      options: { readOnly: false },
    });
    expect(stepMemory({ memory: { automation: "a2", write: true } }, "team_1")?.resource).not.toBe(
      one?.resource,
    );
    expect(stepMemory({ memory: { automation: "a1", write: true } }, "team_2")?.resource).not.toBe(
      one?.resource,
    );
  });

  it("only reads during a test run", () => {
    expect(stepMemory({ memory: { automation: "a1", write: false } }, "team_1")?.options).toEqual({
      readOnly: true,
    });
  });
});

describe("POST /takewon/agent-step with memory", () => {
  it("keeps a run for its own automation and no other", async () => {
    const team = `team-${randomUUID()}`;
    const mine = `a${randomUUID().slice(0, 8)}`;
    const other = `b${randomUUID().slice(0, 8)}`;
    await runStep(request({ automation: mine, write: true }, team));

    expect(await kept(team, mine)).toContain("write a post for the clip");
    expect(await kept(team, other)).toBe("");
    // Another team's automation with the same id is another memory.
    expect(await kept(`team-${randomUUID()}`, mine)).toBe("");

    // The next run of this automation sees the earlier answer; another automation's doesn't.
    const seen = await sentWhile(() => runStep(request({ automation: mine, write: true }, team)));
    expect(seen).toContain("The one rule I keep for every client call.");
    const elsewhere = await sentWhile(() =>
      runStep(request({ automation: other, write: true }, team)),
    );
    expect(elsewhere).not.toContain("The one rule I keep for every client call.");
  });

  it("adds nothing during a test run, or with memory off", async () => {
    const team = `team-${randomUUID()}`;
    const tested = `t${randomUUID().slice(0, 8)}`;
    await runStep(request({ automation: tested, write: false }, team));
    expect(await kept(team, tested)).toBe("");

    await runStep(request(undefined, team));
    expect(await kept(team, tested)).toBe("");
  });

  it("gives the next run the notes an earlier run kept, and none with memory off", async () => {
    const team = `team-${randomUUID()}`;
    const automation = `n${randomUUID().slice(0, 8)}`;
    const where = stepMemory({ memory: { automation, write: true } }, team);
    if (!where) throw new Error("no memory");
    const memory = createAutomationMemory();
    await memory.createThread({
      threadId: where.thread as string,
      resourceId: where.resource as string,
    });
    // What the agent noted in an earlier run, with its working-memory tool.
    await memory.updateWorkingMemory({
      threadId: where.thread as string,
      resourceId: where.resource as string,
      workingMemory: "# Notes\n- The client wants posts that open with a number.",
    });

    const withNotes = await sentWhile(() => runStep(request({ automation, write: true }, team)));
    expect(withNotes).toContain("open with a number");
    const without = await sentWhile(() => runStep(request(undefined, team)));
    expect(without).not.toContain("open with a number");
  });
});
