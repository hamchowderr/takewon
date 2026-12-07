// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest";

const getToken = vi.fn<() => Promise<string | undefined>>();
let cookieHeader = "";
vi.mock("@/lib/auth-server", () => ({ getToken: () => getToken() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(cookieHeader ? { cookie: cookieHeader } : {}),
}));

const { initialConvexToken } = await import("./initial-token");

beforeEach(() => {
  getToken.mockReset();
  cookieHeader = "";
});

describe("initialConvexToken", () => {
  test("a signed-out visitor gets no token and costs no fetch", async () => {
    cookieHeader = "theme=dark";
    expect(await initialConvexToken()).toBeNull();
    expect(getToken).not.toHaveBeenCalled();
  });

  test("a signed-in visitor gets the server's token", async () => {
    cookieHeader = "better-auth.session_token=abc.def";
    getToken.mockResolvedValue("convex-jwt");
    expect(await initialConvexToken()).toBe("convex-jwt");
  });

  test("the secure cookie name counts as signed in", async () => {
    cookieHeader = "__Secure-better-auth.session_token=abc.def";
    getToken.mockResolvedValue("convex-jwt");
    expect(await initialConvexToken()).toBe("convex-jwt");
  });

  test("an ended session gives no token", async () => {
    cookieHeader = "better-auth.session_token=stale";
    getToken.mockResolvedValue(undefined);
    expect(await initialConvexToken()).toBeNull();
  });

  test("a failed token fetch still renders the page, without a head start", async () => {
    cookieHeader = "better-auth.session_token=abc.def";
    getToken.mockRejectedValue(new Error("auth server unreachable"));
    expect(await initialConvexToken()).toBeNull();
  });
});
