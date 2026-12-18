import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import { decryptSecret, encryptSecret, randomHex } from "./crypto";
import { googleAuthorizeUrl, renewGoogleToken } from "./googleOAuth";

beforeAll(() => {
  process.env.CONNECTIONS_SECRET ??= "a-test-secret-that-is-long-enough-1234";
});
afterEach(() => vi.unstubAllGlobals());

async function signIn(expiresIn: number) {
  return {
    accessTokenCipher: await encryptSecret("old-access"),
    refreshTokenCipher: await encryptSecret("refresh"),
    expiresAt: Date.now() + expiresIn,
  };
}

describe("a Google sign-in's access token", () => {
  test("is used as it is while it has time left", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const on = { lost: vi.fn(), save: vi.fn() };
    expect(await renewGoogleToken(await signIn(60 * 60 * 1000), 5 * 60 * 1000, on)).toBe(
      "old-access",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("is renewed near its end, and the new one is kept", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ access_token: "new-access", expires_in: 3600 })),
    );
    const on = { lost: vi.fn(), save: vi.fn() };
    expect(await renewGoogleToken(await signIn(1000), 5 * 60 * 1000, on)).toBe("new-access");
    const saved = on.save.mock.calls[0][0];
    expect(await decryptSecret(saved.accessTokenCipher)).toBe("new-access");
    expect(saved.refreshTokenCipher).toBeUndefined();
    expect(on.lost).not.toHaveBeenCalled();
  });

  test("marks the sign-in lost only when Google refuses it", async () => {
    const on = { lost: vi.fn(), save: vi.fn() };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 401 })),
    );
    expect(await renewGoogleToken(await signIn(0), 0, on)).toBeNull();
    expect(on.lost).toHaveBeenCalledTimes(1);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 503 })),
    );
    expect(await renewGoogleToken(await signIn(0), 0, on)).toBeNull();
    expect(on.lost).toHaveBeenCalledTimes(1);
  });
});

describe("the Google sign-in page", () => {
  test("asks for every scope, a refresh token and carries the state", () => {
    process.env.GOOGLE_MEET_CLIENT_ID = "client";
    const url = new URL(googleAuthorizeUrl(["a", "b"], "state-1", "https://x/callback"));
    expect(url.searchParams.get("scope")).toBe("a b");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("state")).toBe("state-1");
    expect(url.searchParams.get("redirect_uri")).toBe("https://x/callback");
  });
});

test("random names are new each time and the length asked for", () => {
  expect(randomHex()).toMatch(/^[0-9a-f]{48}$/);
  expect(randomHex(5)).toHaveLength(10);
  expect(randomHex()).not.toBe(randomHex());
});
