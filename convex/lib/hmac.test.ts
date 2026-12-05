import { describe, expect, test } from "vitest";
import { hmacBase64url, hmacHex, sameSecret } from "./hmac";

describe("hmac", () => {
  // RFC 4231 test case 2.
  const KEY = "Jefe";
  const DATA = "what do ya want for nothing?";
  const HEX = "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843";

  test("signs as hex and base64url", async () => {
    expect(await hmacHex(KEY, DATA)).toBe(HEX);
    const fromHex = btoa(String.fromCharCode(...HEX.match(/../g)!.map((h) => parseInt(h, 16))))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(await hmacBase64url(KEY, DATA)).toBe(fromHex);
  });

  test("sameSecret matches only the exact text", () => {
    expect(sameSecret(HEX, HEX)).toBe(true);
    expect(sameSecret(`${HEX.slice(0, -1)}4`, HEX)).toBe(false);
    expect(sameSecret(HEX.slice(0, -1), HEX)).toBe(false);
    expect(sameSecret(`${HEX}0`, HEX)).toBe(false);
    expect(sameSecret("", HEX)).toBe(false);
    expect(sameSecret(HEX, "")).toBe(false);
  });
});
