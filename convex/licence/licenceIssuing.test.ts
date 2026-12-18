import { verifyKey } from "@takewon/license";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import vectors from "../../packages/license/test/vectors.json";
import { internal } from "../_generated/api";
import { backend } from "../test.setup";

// takewon's backend as the licence service: a paid invoice gets one Business key, kept
// and emailed once, with an Activate Licence Key button back to the buyer's copy.

const TEST_KEYS = { [vectors.kid]: vectors.publicKey };

// Real keys are signed with k1, whose private half never leaves the live backend; here the
// test pair stands in, trusted only inside this file.
vi.mock("@takewon/license", async (original) => {
  const real = await original<typeof import("@takewon/license")>();
  return {
    ...real,
    issueBusinessKey: (...args: Parameters<typeof real.issueBusinessKey>) =>
      real.issueBusinessKey(args[0], args[1], { ...args[2], publicKeys: TEST_KEYS }),
  };
});

const INVOICE = {
  id: "in_1Abc",
  paidAt: Date.UTC(2026, 11, 6, 12) / 1000,
  email: " Rosa@Saltwater.test ",
  name: "Saltwater Media",
};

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

const rows = (t: ReturnType<typeof backend>) =>
  t.run((ctx) => ctx.db.query("issuedLicences").collect());

describe("a paid Business invoice", () => {
  test("gets one signed key, kept and emailed with an Activate button to the buyer's copy", async () => {
    const t = backend();
    const result = await t.action(internal.licence.licenceIssuing.issueForInvoice, {
      invoice: INVOICE,
      copyUrl: "https://clips.saltwater.test",
    });
    expect(result).toEqual({ created: true });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const [row] = await rows(t);
    expect(row).toMatchObject({
      invoiceId: "in_1Abc",
      edition: "paid",
      email: "rosa@saltwater.test",
      name: "Saltwater Media",
      updatesUntil: INVOICE.paidAt + 365 * 24 * 60 * 60,
    });
    expect(row!.emailedAt).toEqual(expect.any(Number));
    const checked = verifyKey(row!.key, TEST_KEYS);
    expect(checked.ok && checked.licence.edition).toBe("paid");

    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toBe("Your takewon Business licence key");
    expect(sent[0]!.text).toContain(row!.key);
    expect(sent[0]!.text).toContain(
      `https://clips.saltwater.test/settings/plan?key=${encodeURIComponent(row!.key)}`,
    );
  });

  test("paid twice over (a retried webhook) still makes one key and one email", async () => {
    const t = backend();
    await t.action(internal.licence.licenceIssuing.issueForInvoice, { invoice: INVOICE });
    const again = await t.action(internal.licence.licenceIssuing.issueForInvoice, {
      invoice: { ...INVOICE, id: " in_1Abc " },
    });
    expect(again).toEqual({ created: false });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await rows(t)).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });

  test("two records racing for one invoice keep the first", async () => {
    const t = backend();
    const args = {
      invoiceId: "in_race",
      edition: "paid" as const,
      email: "rosa@saltwater.test",
      name: "Saltwater Media",
      key: "TKW1.a.b",
    };
    expect(await t.mutation(internal.licence.licenceIssuing.record, args)).toEqual({
      created: true,
    });
    expect(
      await t.mutation(internal.licence.licenceIssuing.record, { ...args, key: "TKW1.c.d" }),
    ).toEqual({
      created: false,
    });
    const [row] = await rows(t);
    expect(row!.key).toBe("TKW1.a.b");
  });

  test("a deployment without the signing key issues nothing", async () => {
    delete process.env.TAKEWON_LICENSE_SIGNING_KEY;
    const t = backend();
    await expect(
      t.action(internal.licence.licenceIssuing.issueForInvoice, { invoice: INVOICE }),
    ).rejects.toThrow(/can't issue licence keys/);
    expect(await rows(t)).toHaveLength(0);
  });

  test("a signing key that doesn't match the trusted public key issues nothing", async () => {
    process.env.TAKEWON_LICENSE_SIGNING_KEY = "11".repeat(32);
    const t = backend();
    await expect(
      t.action(internal.licence.licenceIssuing.issueForInvoice, { invoice: INVOICE }),
    ).rejects.toThrow(/does not match the trusted public key/);
    expect(await rows(t)).toHaveLength(0);
  });
});
