import { describe, expect, test } from "vitest";
import { slackSigned } from "./slackSignature";

const SECRET = "8f742231b10e8888abcd99yyyzzz85a5";

async function sign(body: string, timestamp: string, secret = SECRET): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`v0:${timestamp}:${body}`),
  );
  return `v0=${Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

describe("slackSigned", () => {
  const body = "token=x&team_id=T1&payload=%7B%7D";
  const now = 1_700_000_000_000;
  const timestamp = String(now / 1000);

  test("takes a recent request signed with the secret", async () => {
    const signature = await sign(body, timestamp);
    expect(await slackSigned(SECRET, { body, timestamp, signature, now })).toBe(true);
  });

  test("refuses another secret, a changed body, an old request and a broken header", async () => {
    const signature = await sign(body, timestamp);
    const wrong = await sign(body, timestamp, "another-secret");
    expect(await slackSigned(SECRET, { body, timestamp, signature: wrong, now })).toBe(false);
    expect(await slackSigned(SECRET, { body: `${body}x`, timestamp, signature, now })).toBe(false);
    expect(
      await slackSigned(SECRET, { body, timestamp, signature, now: now + 6 * 60 * 1000 }),
    ).toBe(false);
    expect(await slackSigned(SECRET, { body, timestamp, signature: "v0=nope", now })).toBe(false);
    expect(await slackSigned(SECRET, { body, timestamp: "", signature, now })).toBe(false);
  });
});
