import { beforeEach, describe, expect, test, vi } from "vitest";

const { linkSocial } = vi.hoisted(() => ({
  linkSocial: vi.fn<(request: Request) => Promise<Response>>(),
}));
vi.mock("@/lib/auth-server", () => ({ handler: { POST: linkSocial } }));

import { POST } from "./route";

function press(body: unknown, address = "https://dash.test/api/integrations/zoom/start") {
  return POST(
    new Request(address, {
      method: "POST",
      headers: { cookie: "better-auth.session_token=abc", origin: "https://dash.test" },
      body: JSON.stringify(body),
    }),
  );
}

describe("starting a Zoom link from Settings", () => {
  beforeEach(() => {
    linkSocial.mockReset();
    linkSocial.mockImplementation(async () => {
      const headers = new Headers({ "content-type": "application/json" });
      headers.append("set-cookie", "better-auth.state=s1; Path=/; HttpOnly");
      return new Response(JSON.stringify({ url: "https://zoom.test/oauth/authorize?state=s1" }), {
        status: 200,
        headers,
      });
    });
  });

  test("links the member's own Zoom and names that app in a short-lived cookie", async () => {
    const answer = await press({});
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ url: "https://zoom.test/oauth/authorize?state=s1" });
    const sent = linkSocial.mock.calls[0][0];
    expect(new URL(sent.url).pathname).toBe("/api/auth/link-social");
    expect(sent.headers.get("cookie")).toBe("better-auth.session_token=abc");
    expect(await sent.json()).toEqual({
      provider: "zoom",
      callbackURL: "/settings/integrations/zoom?zoom=linked",
      errorCallbackURL: "/settings/integrations/zoom?zoom=refused",
      disableRedirect: true,
    });
    const cookies = answer.headers.getSetCookie();
    expect(cookies).toContain("better-auth.state=s1; Path=/; HttpOnly");
    expect(cookies).toContain(
      "takewon_zoom_app=zoom; Path=/api/integrations/zoom; Max-Age=600; HttpOnly; SameSite=Lax; Secure",
    );
  });

  test("links a whole Zoom account through the account app", async () => {
    const answer = await press({ wholeAccount: true });
    expect(await linkSocial.mock.calls[0][0].json()).toMatchObject({
      provider: "zoom-account",
      callbackURL: "/settings/integrations/zoom?zoomAccount=linked",
      errorCallbackURL: "/settings/integrations/zoom?zoomAccount=refused",
    });
    expect(answer.headers.getSetCookie()).toContain(
      "takewon_zoom_app=zoom-account; Path=/api/integrations/zoom; Max-Age=600; HttpOnly; SameSite=Lax; Secure",
    );
  });

  test("leaves Secure off on a plain http dashboard (local development)", async () => {
    const answer = await press({}, "http://localhost:3000/api/integrations/zoom/start");
    expect(answer.headers.getSetCookie()).toContain(
      "takewon_zoom_app=zoom; Path=/api/integrations/zoom; Max-Age=600; HttpOnly; SameSite=Lax",
    );
  });

  test("passes Better Auth's refusal on, with no cookie, when nobody is signed in", async () => {
    linkSocial.mockResolvedValue(new Response("Unauthorized", { status: 401 }));
    const answer = await press({});
    expect(answer.status).toBe(401);
    expect(answer.headers.getSetCookie()).toEqual([]);
  });
});
