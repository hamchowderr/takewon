import { afterEach, describe, expect, test, vi } from "vitest";

import { configureChatKitProxy } from "@/lib/mastra-proxy";

import { GET } from "./route";

// Opening the agent panel looks the user up once and reads its four parts side by side.

afterEach(() => {
  vi.unstubAllGlobals();
  configureChatKitProxy({});
});

describe("the agent panel's opening request", () => {
  test("looks the user up once and reads every part", async () => {
    const getUserId = vi.fn(async () => "u1~team_1");
    configureChatKitProxy({ getUserId });
    const upstream: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      upstream.push(new URL(url).pathname);
      if (url.endsWith("/om")) return new Response("boom", { status: 500 });
      return Response.json({ from: new URL(url).pathname });
    });
    const response = await GET(new Request("http://localhost/api/agent-controller/open"));
    expect(getUserId).toHaveBeenCalledOnce();
    expect(upstream.sort()).toEqual([
      "/agent-controller/goal",
      "/agent-controller/om",
      "/agent-controller/schedules",
      "/agent-controller/threads",
    ]);
    expect(await response.json()).toEqual({
      threads: { from: "/agent-controller/threads" },
      goal: { from: "/agent-controller/goal" },
      om: null,
      schedules: { from: "/agent-controller/schedules" },
    });
  });

  test("answers 401 and reads nothing when nobody is signed in", async () => {
    configureChatKitProxy({ getUserId: async () => null });
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const response = await GET(new Request("http://localhost/api/agent-controller/open"));
    expect(response.status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
