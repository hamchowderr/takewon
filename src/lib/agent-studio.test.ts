// @vitest-environment node
import { describe, expect, test } from "vitest";

import { STUDIO_TOKEN_SECONDS, studioLink } from "./agent-studio";

const decode = (token: string) =>
  JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());

describe("the Studio link", () => {
  test("carries a signed token for the agent server, good for eight hours", async () => {
    const now = Date.UTC(2026, 10, 29, 4, 0, 0);
    const link = await studioLink({
      canOpen: true,
      address: "https://agent.example.test/studio",
      secret: "s".repeat(32),
      userId: "user_1",
      now,
    });
    if (!("url" in link)) throw new Error("expected a link");
    const url = new URL(link.url);
    expect(url.origin + url.pathname).toBe("https://agent.example.test/studio/");
    const header = url.searchParams.get("auth_header") ?? "";
    expect(header.startsWith("Bearer ")).toBe(true);
    const claims = decode(header.slice("Bearer ".length));
    expect(claims).toMatchObject({ sub: "user_1", aud: "takewon-agent" });
    expect(claims.exp - claims.iat).toBe(STUDIO_TOKEN_SECONDS);
  });

  test("is refused to anyone Convex did not allow, and says what is missing", async () => {
    const base = { address: "https://a.test/studio", secret: "x", userId: "u" };
    expect(await studioLink({ ...base, canOpen: false })).toEqual({ problem: "not-allowed" });
    expect(await studioLink({ ...base, canOpen: true, address: null })).toEqual({
      problem: "no-address",
    });
    expect(await studioLink({ ...base, canOpen: true, secret: undefined })).toEqual({
      problem: "no-secret",
    });
  });
});
