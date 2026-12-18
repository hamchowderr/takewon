import { verifyKey } from "@takewon/license";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import vectors from "../../packages/license/test/vectors.json";
import { backend } from "../test.setup";

// The licence service's free key, n8n's "Send me a free license key": a copy's backend
// asks, the key is emailed with an Activate Licence Key button back to that copy.

const TEST_KEYS = { [vectors.kid]: vectors.publicKey };

// The test pair stands in for k1, trusted only inside this file.
vi.mock("@takewon/license", async (original) => {
  const real = await original<typeof import("@takewon/license")>();
  return {
    ...real,
    issueRegisteredKey: (...args: Parameters<typeof real.issueRegisteredKey>) =>
      real.issueRegisteredKey(args[0], args[1], { ...args[2], publicKeys: TEST_KEYS }),
  };
});

const COPY = { copyId: "copy-saltwater", copyUrl: "https://clips.saltwater.test/" };

let sent: { to: string; subject: string; text: string }[];

beforeEach(() => {
  process.env.TOSEND_API_KEY = "tsend_test";
  process.env.EMAIL_FROM = "keys@takewon.test";
  process.env.TAKEWON_LICENSE_SIGNING_KEY = vectors.privateKey;
  process.env.TAKEWON_LICENSE_SIGNING_KID = vectors.kid;
  sent = [];
  vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    sent.push({ to: body.to?.[0]?.email ?? body.to, subject: body.subject, text: body.text });
    return new Response(JSON.stringify({ message_id: "m1" }), { status: 200 });
  });
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const name of [
    "TOSEND_API_KEY",
    "EMAIL_FROM",
    "TAKEWON_LICENSE_SIGNING_KEY",
    "TAKEWON_LICENSE_SIGNING_KID",
  ]) {
    delete process.env[name];
  }
});

function ask(t: ReturnType<typeof backend>, body: Record<string, unknown>) {
  return t.fetch("/licence/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const rows = (t: ReturnType<typeof backend>) =>
  t.run((ctx) => ctx.db.query("issuedLicences").collect());

describe("a free key asked for from a copy", () => {
  test("is a Registered key, emailed with an Activate button to that copy", async () => {
    const t = backend();
    const answer = await ask(t, { email: " Rosa@Saltwater.test ", ...COPY });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ outcome: "sent" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const [row] = await rows(t);
    expect(row).toMatchObject({
      edition: "registered",
      email: "rosa@saltwater.test",
      mailbox: "rosa@saltwater.test",
      copyId: "copy-saltwater",
      copyUrl: "https://clips.saltwater.test",
    });
    expect(row!.invoiceId).toBeUndefined();
    const checked = verifyKey(row!.key, TEST_KEYS);
    expect(checked.ok && checked.licence.edition).toBe("registered");
    expect(checked.ok && checked.licence.updatesUntil).toBeNull();

    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe("rosa@saltwater.test");
    expect(sent[0]!.subject).toBe("Your free takewon licence key");
    expect(sent[0]!.text).toContain(
      `https://clips.saltwater.test/settings/plan?key=${encodeURIComponent(row!.key)}`,
    );
  });

  test("asked again for the same mailbox re-sends the same key to the newest copy", async () => {
    const t = backend();
    await ask(t, { email: "rosa@saltwater.test", ...COPY });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const [first] = await rows(t);

    const again = await ask(t, {
      email: "Rosa+studio@Saltwater.test",
      copyId: "copy-new-server",
      copyUrl: "https://new.saltwater.test",
    });
    expect(again.status).toBe(200);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const all = await rows(t);
    expect(all).toHaveLength(1);
    expect(all[0]!.key).toBe(first!.key);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.text).toContain("https://new.saltwater.test/settings/plan?key=");
  });

  test("refuses a malformed or throwaway address and keeps nothing", async () => {
    const t = backend();
    for (const email of ["rosa", "rosa@mailinator.com"]) {
      const answer = await ask(t, { email, ...COPY });
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({ outcome: "invalid" });
    }
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await rows(t)).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  test("refuses a copy address that isn't a web address", async () => {
    const t = backend();
    const answer = await ask(t, {
      email: "rosa@saltwater.test",
      copyId: "copy-saltwater",
      copyUrl: "javascript:alert(1)",
    });
    expect(answer.status).toBe(400);
    expect(await rows(t)).toHaveLength(0);
  });

  test("stops at three a day for one mailbox, with a plain wait message", async () => {
    const t = backend();
    for (let i = 0; i < 3; i++) {
      expect(
        (await ask(t, { email: "rosa@saltwater.test", ...COPY, copyId: `c${i}` })).status,
      ).toBe(200);
    }
    const fourth = await ask(t, { email: "rosa@saltwater.test", ...COPY, copyId: "c4" });
    expect(fourth.status).toBe(429);
    expect(((await fourth.json()) as { message: string }).message).toMatch(
      /^Too many free key requests\. Try again in about/,
    );
  });

  test("stops at three a day from one copy", async () => {
    const t = backend();
    for (const name of ["a", "b", "c"]) {
      expect((await ask(t, { email: `${name}@saltwater.test`, ...COPY })).status).toBe(200);
    }
    expect((await ask(t, { email: "d@saltwater.test", ...COPY })).status).toBe(429);
  });

  test("a deployment without the signing key answers nothing is here", async () => {
    delete process.env.TAKEWON_LICENSE_SIGNING_KEY;
    const t = backend();
    const answer = await ask(t, { email: "rosa@saltwater.test", ...COPY });
    expect(answer.status).toBe(404);
    expect(await rows(t)).toHaveLength(0);
  });
});
