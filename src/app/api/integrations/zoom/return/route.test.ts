import { describe, expect, test } from "vitest";

import { GET } from "./route";

const BACK = "https://dash.test/api/integrations/zoom/return?code=c1&state=s1";
const CLEARED =
  "takewon_zoom_app=; Path=/api/integrations/zoom; Max-Age=0; HttpOnly; SameSite=Lax; Secure";

function comeBack(cookie?: string) {
  return GET(new Request(BACK, { headers: cookie ? { cookie } : {} }));
}

describe("Zoom sending a member back to the dashboard", () => {
  test("hands the code and state to the member's own Zoom app", () => {
    const answer = comeBack("other=1; takewon_zoom_app=zoom");
    expect(answer.status).toBe(302);
    expect(answer.headers.get("location")).toBe("/api/auth/callback/zoom?code=c1&state=s1");
    expect(answer.headers.getSetCookie()).toEqual([CLEARED]);
  });

  test("hands them to the whole-account app when that is the one started", () => {
    const answer = comeBack("takewon_zoom_app=zoom-account");
    expect(answer.headers.get("location")).toBe("/api/auth/callback/zoom-account?code=c1&state=s1");
    expect(answer.headers.getSetCookie()).toEqual([CLEARED]);
  });

  test("says the sign-in did not finish when the cookie is gone", () => {
    const answer = comeBack();
    expect(answer.status).toBe(302);
    expect(answer.headers.get("location")).toBe("/settings/integrations/zoom?zoom=refused");
  });

  test("treats a cookie naming no Zoom app as gone", () => {
    const answer = comeBack("takewon_zoom_app=slack");
    expect(answer.headers.get("location")).toBe("/settings/integrations/zoom?zoom=refused");
  });
});
