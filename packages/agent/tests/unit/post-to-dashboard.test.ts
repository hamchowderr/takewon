import { afterEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  CONVEX_SITE_URL: "https://site.test" as string | undefined,
  CONVEX_URL: undefined as string | undefined,
  MASTRA_JWT_SECRET: "s".repeat(40) as string | undefined,
  AGENT_CONVEX_SECRET: undefined as string | undefined,
}));
vi.mock("../../src/lib/env", () => ({ env }));
import { askDashboard, postToDashboard } from "../../src/mastra/takewon/dashboard-site";

/**
 * Every call this server makes to the dashboard's backend: signed for the dashboard,
 * sent as JSON, and answered with null (and a log line) whenever it does not work.
 */
const saved = { ...env };
afterEach(() => {
  Object.assign(env, saved);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a call to the dashboard", () => {
  it("is signed, sent as JSON, and reads the answer", async () => {
    const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () =>
      Response.json({ ok: true }),
    );
    vi.stubGlobal("fetch", fetched);
    expect(await postToDashboard("/teams/person", { a: "1" }, "[test] failed")).toEqual({
      ok: true,
    });
    const [url, init] = fetched.mock.calls[0];
    expect(url).toBe("https://site.test/teams/person");
    const headers = init?.headers as Record<string, string>;
    expect(headers.authorization).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    expect(headers["content-type"]).toBe("application/json");
    expect(init?.body).toBe(JSON.stringify({ a: "1" }));
  });

  it("is not made when the dashboard is not set up", async () => {
    env.MASTRA_JWT_SECRET = undefined;
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    expect(await postToDashboard("/x", {}, "[test] failed")).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("answers null and logs when the dashboard answers with an error", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async () => new Response("no", { status: 500 }));
    expect(await postToDashboard("/x", {}, "[test] failed")).toBeNull();
    expect(logged).toHaveBeenCalledWith("[test] failed", expect.any(Error));
  });

  it("can take a 404 as nothing found, without a log", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async () => new Response("none", { status: 404 }));
    expect(await postToDashboard("/x", {}, "[test] failed", { notFoundIsNull: true })).toBeNull();
    expect(logged).not.toHaveBeenCalled();
  });
});

// dash-okrp.10: callers that must tell "the team has none" from "could not ask".
describe("askDashboard", () => {
  it("tells a 404 apart from a dashboard that could not answer", async () => {
    vi.stubGlobal("fetch", async () => new Response("none", { status: 404 }));
    expect(await askDashboard("/x", {})).toEqual({ kind: "not-found" });

    vi.stubGlobal("fetch", async () => new Response("no", { status: 502 }));
    expect((await askDashboard("/x", {})).kind).toBe("unavailable");

    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    expect((await askDashboard("/x", {})).kind).toBe("unavailable");

    vi.stubGlobal("fetch", async () => Response.json({ key: "k" }));
    expect(await askDashboard("/x", {})).toEqual({ kind: "ok", body: { key: "k" } });
  });

  it("gives up after the caller's own time limit", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    vi.stubGlobal("fetch", async () => Response.json({}));
    await askDashboard("/x", {}, { timeoutMs: 30_000 });
    expect(timeout).toHaveBeenCalledWith(30_000);
    await askDashboard("/x", {});
    expect(timeout).toHaveBeenLastCalledWith(15_000);
  });
});
