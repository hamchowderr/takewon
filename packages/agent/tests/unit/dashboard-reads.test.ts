import { afterEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  CONVEX_SITE_URL: "https://site.test" as string | undefined,
  MASTRA_JWT_SECRET: "s".repeat(40),
  USE_AIMOCK: false,
}));
vi.mock("../../src/lib/env", () => ({ env }));
import { planToken, usePlanTokensForTests } from "../../src/mastra/takewon/chatgpt-plan";
import { teamKey, useTeamKeysForTests } from "../../src/mastra/takewon/team-key";

/**
 * The team key and ChatGPT plan token are read from the dashboard through askDashboard
 * (dash-okrp.10): a 404 means the team has none, and a dashboard that cannot answer
 * leaves the last known value in use.
 */
afterEach(() => {
  useTeamKeysForTests();
  usePlanTokensForTests();
  vi.unstubAllGlobals();
});

function answering(...responses: Array<() => Response>) {
  const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => {
    const next = responses.shift();
    if (!next) throw new Error("no more answers");
    return next();
  });
  vi.stubGlobal("fetch", fetched);
  return fetched;
}

describe("reads from the dashboard", () => {
  it("reads the team's key, and takes a 404 as none", async () => {
    const fetched = answering(
      () => Response.json({ key: "sk-ant-one" }),
      () => new Response("none", { status: 404 }),
    );
    expect(await teamKey("team_1")).toBe("sk-ant-one");
    expect(await teamKey("team_2")).toBeNull();
    expect(fetched.mock.calls[0][0]).toBe("https://site.test/agent/team-key");
    expect(fetched.mock.calls[0][1]?.body).toBe(JSON.stringify({ organizationId: "team_1" }));
  });

  it("keeps the server's key when the dashboard fails", async () => {
    answering(() => new Response("down", { status: 502 }));
    expect(await teamKey("team_1")).toBeNull();
  });

  it("reads the plan token, and takes a 404 as no sign-in", async () => {
    const fetched = answering(
      () => Response.json({ accessToken: "tok" }),
      () => new Response("none", { status: 404 }),
    );
    expect(await planToken("team_1")).toBe("tok");
    expect(await planToken("team_2")).toBeNull();
    expect(fetched.mock.calls[0][0]).toBe("https://site.test/agent/chatgpt-plan");
  });

  it("has no plan token when the dashboard cannot be reached", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    expect(await planToken("team_1")).toBeNull();
  });
});
