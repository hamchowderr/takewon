import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * With JWKS set, Convex checks sign-in tokens against the keys in the setting instead of
 * fetching /api/auth/convex/jwks from itself after every new token (dash-h0sh.9).
 */
const KEY = {
  id: "key-1",
  alg: "RS256",
  publicKey: JSON.stringify({ kty: "RSA", n: "abc", e: "AQAB" }),
  privateKey: "encrypted",
  createdAt: "2026-12-07T00:00:00.000Z",
};

async function provider() {
  vi.resetModules();
  const config = (await import("./auth.config")).default;
  return config.providers[0] as { jwks?: string; issuer: string };
}

afterEach(() => {
  delete process.env.JWKS;
  delete process.env.CONVEX_SITE_URL;
});

describe("Convex sign-in keys", () => {
  it("fetches the keys from the backend when JWKS is unset", async () => {
    process.env.CONVEX_SITE_URL = "https://dash.example";
    const { jwks } = await provider();
    expect(jwks).toBe("https://dash.example/api/auth/convex/jwks");
  });

  it("uses the keys in JWKS when it is set, with no fetch", async () => {
    process.env.CONVEX_SITE_URL = "https://dash.example";
    process.env.JWKS = JSON.stringify([KEY]);
    const { jwks } = await provider();
    expect(jwks?.startsWith("data:text/")).toBe(true);
    const published = JSON.parse(atob(jwks!.slice(jwks!.indexOf(",") + 1)));
    expect(published.keys).toEqual([
      expect.objectContaining({ kid: "key-1", alg: "RS256", kty: "RSA", n: "abc" }),
    ]);
    expect(JSON.stringify(published)).not.toContain("encrypted");
  });
});
