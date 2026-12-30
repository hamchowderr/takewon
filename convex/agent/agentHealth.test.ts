import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { api, internal } from "../_generated/api";
import { FAILURES_BEFORE_ALERT, nextAgentHealth, pingAgent } from "../lib/agentHealth";
import { addPerson, backend } from "../test.setup";
import { watchQueuedEmails } from "../lib/emailQueue.testkit";

const queuedEmails = watchQueuedEmails();

type Backend = ReturnType<typeof backend>;

const AGENT = "https://agent.example";

beforeEach(() => {
  process.env.OPERATOR_EMAILS = "operator.person@example.test";
  process.env.AGENT_URL = AGENT;
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.OPERATOR_EMAILS;
  delete process.env.AGENT_URL;
});

/** Makes the agent answer like the real one, or not at all. */
function agentAnswers(answers: boolean) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    asked.push(String(input));
    if (!answers) throw new TypeError("fetch failed");
    return Response.json({ success: true });
  });
  return asked;
}

/** The emails waiting to go out, as [to, subject]. */
async function emails(t: Backend): Promise<[string, string][]> {
  const scheduled = queuedEmails();
  return scheduled
    .filter((job) => job.name.startsWith("team/email:send"))
    .map((job) => {
      const args = job.args[0] as { to: string; subject: string };
      return [args.to, args.subject];
    });
}

describe("checking the agent server", () => {
  test("a dead address shows as unreachable and emails the operator once, after 2 checks", async () => {
    const t = backend();
    const asked = agentAnswers(false);

    await t.action(internal.agent.agentHealth.check, {});
    expect(asked).toEqual([`${AGENT}/health`]);
    expect(await t.query(internal.agent.agentHealth.latestCheck, {})).toMatchObject({
      status: "checking_again",
      failures: 1,
      address: AGENT,
      reason: "Nothing answers at this address.",
    });
    expect(await emails(t)).toEqual([]);

    await t.action(internal.agent.agentHealth.check, {});
    expect(await t.query(internal.agent.agentHealth.latestCheck, {})).toMatchObject({
      status: "unreachable",
      failures: FAILURES_BEFORE_ALERT,
      alerted: true,
    });
    expect(await emails(t)).toEqual([
      ["operator.person@example.test", "The agent server can't be reached"],
    ]);

    // Still down: no second email.
    await t.action(internal.agent.agentHealth.check, {});
    expect(await emails(t)).toHaveLength(1);
  });

  test("the alert clears, with an email, when the agent answers again", async () => {
    const t = backend();
    agentAnswers(false);
    await t.action(internal.agent.agentHealth.check, {});
    await t.action(internal.agent.agentHealth.check, {});

    agentAnswers(true);
    await t.action(internal.agent.agentHealth.check, {});
    expect(await t.query(internal.agent.agentHealth.latestCheck, {})).toMatchObject({
      status: "answering",
      failures: 0,
      reason: null,
      downSince: null,
      alerted: false,
    });
    expect((await emails(t)).map(([, subject]) => subject)).toEqual([
      "The agent server can't be reached",
      "The agent server answers again",
    ]);
  });

  test("a healthy agent sends no email", async () => {
    const t = backend();
    agentAnswers(true);
    await t.action(internal.agent.agentHealth.check, {});
    expect(await t.query(internal.agent.agentHealth.latestCheck, {})).toMatchObject({
      status: "answering",
    });
    expect(await emails(t)).toEqual([]);
  });

  test("no AGENT_URL is shown as not set up, without asking anything", async () => {
    delete process.env.AGENT_URL;
    const t = backend();
    const asked = agentAnswers(true);
    await t.action(internal.agent.agentHealth.check, {});
    expect(asked).toEqual([]);
    expect(await t.query(internal.agent.agentHealth.latestCheck, {})).toMatchObject({
      status: "not_set_up",
      address: null,
    });
  });

  test("only the operator reads it or checks again", async () => {
    const t = backend();
    agentAnswers(true);
    const operator = await addPerson(t, "Operator Person");
    const someone = await addPerson(t, "Someone Else");
    expect(await operator.as.action(api.agent.agentHealth.checkNow, {})).toBeNull();
    expect(await operator.as.query(api.agent.agentHealth.read, {})).toMatchObject({
      status: "answering",
    });
    expect(await someone.as.query(api.agent.agentHealth.read, {})).toBeNull();
    await expect(someone.as.action(api.agent.agentHealth.checkNow, {})).rejects.toThrow(
      /Only the operator/,
    );
  });
});

describe("pingAgent", () => {
  test("another site answering at the address does not count", async () => {
    const answer = async () => new Response("<html>Welcome</html>", { status: 200 });
    expect(await pingAgent(AGENT, answer as typeof fetch)).toEqual({
      ok: false,
      reason: "Something else answers at this address, not the agent server.",
    });
  });

  test("an error status is the reason", async () => {
    const answer = async () => new Response("Bad gateway", { status: 502 });
    expect(await pingAgent(AGENT, answer as typeof fetch)).toEqual({
      ok: false,
      reason: "The agent server is having trouble.",
    });
  });

  test("no answer in time says so", async () => {
    const hang = (_: unknown, init?: RequestInit) =>
      new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
      );
    expect(await pingAgent(AGENT, hang as typeof fetch, 20)).toEqual({
      ok: false,
      reason: "It took too long to answer.",
    });
  });
});

describe("nextAgentHealth", () => {
  test("a new address starts its count again", () => {
    const first = nextAgentHealth(null, "https://old.example", { ok: false, reason: "x" }, 1);
    const second = nextAgentHealth(first.row, "https://old.example", { ok: false, reason: "x" }, 2);
    expect(second.alert).toBe("down");
    const moved = nextAgentHealth(second.row, "https://new.example", { ok: false, reason: "y" }, 3);
    expect(moved.row).toMatchObject({ failures: 1, status: "checking_again", alertedAt: null });
    expect(moved.alert).toBeNull();
  });
});
