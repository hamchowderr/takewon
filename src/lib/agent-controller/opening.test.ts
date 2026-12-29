import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { forgetOpening, OPENING_MS, readPart } from "./opening";

// The agent panel opens with one request; each part reads its own endpoint only when the
// shared answer lacks it or the panel opened a while ago.

let calls: string[];
beforeEach(() => {
  calls = [];
  forgetOpening();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url === "/api/agent-controller/open") {
      return Response.json({
        threads: { threads: [{ id: "t1" }] },
        goal: { objective: null },
        om: null,
        schedules: { schedules: [] },
      });
    }
    return Response.json({ own: url });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("opening the agent panel", () => {
  test("the parts mounting together share one request", async () => {
    const now = 1_000_000;
    const [threads, goal, schedules] = await Promise.all([
      readPart("threads", "/api/agent-controller/threads", now),
      readPart("goal", "/api/agent-controller/goal", now),
      readPart("schedules", "/api/agent-controller/schedules", now + 10),
    ]);
    expect(threads).toEqual({ threads: [{ id: "t1" }] });
    expect(goal).toEqual({ objective: null });
    expect(schedules).toEqual({ schedules: [] });
    expect(calls).toEqual(["/api/agent-controller/open"]);
  });

  test("a part the shared answer couldn't read is read from its own endpoint", async () => {
    const om = await readPart("om", "/api/agent-controller/om", 2_000_000);
    expect(om).toEqual({ own: "/api/agent-controller/om" });
    expect(calls).toEqual(["/api/agent-controller/open", "/api/agent-controller/om"]);
  });

  test("a panel opened again later gets a fresh answer", async () => {
    await readPart("threads", "/api/agent-controller/threads", 3_000_000);
    await readPart("threads", "/api/agent-controller/threads", 3_000_000 + OPENING_MS + 1);
    expect(calls).toEqual(["/api/agent-controller/open", "/api/agent-controller/open"]);
  });

  test("when the shared request fails, each part reads its own endpoint", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      calls.push(String(input));
      if (String(input).endsWith("/open")) return new Response("down", { status: 502 });
      return Response.json({ threads: [] });
    });
    expect(await readPart("threads", "/api/agent-controller/threads", 4_000_000)).toEqual({
      threads: [],
    });
    expect(calls).toEqual(["/api/agent-controller/open", "/api/agent-controller/threads"]);
  });
});
