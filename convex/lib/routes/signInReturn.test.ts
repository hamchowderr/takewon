import { describe, expect, test } from "vitest";
import { backend } from "../../test.setup";

// Every provider's sign-in return address sends a person back to the right settings page
// when the sign-in came back without a code, saying whether they cancelled.

const RETURNS = [
  ["/discord/callback", "/settings/integrations/discord?discord="],
  ["/discord/role-callback", "/discord/linked-role?discord="],
  ["/slack/callback", "/settings/integrations/slack?slack="],
] as const;

async function back(path: string, query: string) {
  const t = backend();
  const join = path.includes("?") ? "&" : "?";
  const answer = await t.fetch(`${path}${query ? join + query : ""}`, { method: "GET" });
  expect(answer.status).toBe(302);
  return answer.headers.get("location") ?? "";
}

describe("coming back from a sign-in without a code", () => {
  test.each(RETURNS)("%s goes back to its page, cancelled or refused", async (path, page) => {
    expect(await back(path, "error=access_denied")).toContain(`${page}cancelled`);
    expect(await back(path, "error=server_error")).toContain(`${page}refused`);
  });
});

describe("services that sign in through Better Auth", () => {
  test("/google-meet/callback hands the whole answer on to Better Auth's callback", async () => {
    expect(await back("/google-meet/callback", "code=abc&state=xyz")).toBe(
      "http://localhost:3000/api/auth/callback/google-workspace?code=abc&state=xyz",
    );
    expect(await back("/google-meet/callback", "error=access_denied")).toBe(
      "http://localhost:3000/api/auth/callback/google-workspace?error=access_denied",
    );
  });

  test("/dropbox/callback hands the whole answer on to Better Auth's callback", async () => {
    expect(await back("/dropbox/callback", "code=abc&state=xyz")).toBe(
      "http://localhost:3000/api/auth/callback/dropbox?code=abc&state=xyz",
    );
    expect(await back("/dropbox/callback", "error=access_denied")).toBe(
      "http://localhost:3000/api/auth/callback/dropbox?error=access_denied",
    );
  });

  test("/zoom/callback hands the answer to the dashboard, which knows which Zoom app it is", async () => {
    expect(await back("/zoom/callback", "code=abc&state=xyz")).toBe(
      "http://localhost:3000/api/integrations/zoom/return?code=abc&state=xyz",
    );
    expect(await back("/zoom/callback", "error=access_denied")).toBe(
      "http://localhost:3000/api/integrations/zoom/return?error=access_denied",
    );
  });

  test("/microsoft/callback hands Microsoft 365 and OneDrive answers on to Better Auth", async () => {
    expect(await back("/microsoft/callback", "code=abc&state=xyz")).toBe(
      "http://localhost:3000/api/auth/callback/microsoft?code=abc&state=xyz",
    );
    expect(await back("/microsoft/callback", "error=access_denied")).toBe(
      "http://localhost:3000/api/auth/callback/microsoft?error=access_denied",
    );
    // The Teams app's own sign-in still finishes here.
    expect(await back("/microsoft/callback", "error=access_denied&state=teams.x")).toContain(
      "/settings/integrations/teams?teams=cancelled",
    );
  });
});
