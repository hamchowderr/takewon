import { signRefundList } from "@takewon/license";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import vectors from "../../packages/license/test/vectors.json";
import { internal } from "../_generated/api";
import { planFor, REFUNDED_KEY } from "../lib/plan";
import { backend } from "../test.setup";

// A copy that uses a licence key reads the refund list once a day. A key on it runs as
// Community; a list that fails to load or to check out changes nothing.

vi.mock("@takewon/license", async (original) => {
  const { default: v } = await import("../../packages/license/test/vectors.json");
  return {
    ...(await original<typeof import("@takewon/license")>()),
    PUBLIC_KEYS: { [v.kid]: v.publicKey },
  };
});

// The list built into a release (scripts/stamp-refund-list.mjs).
const release = vi.hoisted(() => ({ list: null as string | null }));
vi.mock("../lib/releaseRefundList", () => ({
  get RELEASE_REFUND_LIST() {
    return release.list;
  },
}));

const PAID = vectors.keys.paid;

function list(revoked: string[], iat = 1_765_000_000, privateKey = vectors.privateKey) {
  return signRefundList({ v: 1, kid: vectors.kid, iat, revoked }, privateKey);
}

let served: () => Response;
let asked: string[];

beforeEach(() => {
  process.env.LICENSE_GATES = "on";
  process.env.TAKEWON_LICENSE_KEY = PAID.key;
  asked = [];
  served = () => new Response(list([PAID.payload.lid]));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    asked.push(String(input));
    return served();
  });
});

afterEach(() => {
  release.list = null;
  vi.unstubAllGlobals();
  for (const name of [
    "LICENSE_GATES",
    "TAKEWON_LICENSE_KEY",
    "TAKEWON_LICENSE_ONLINE_CHECKS",
    "TAKEWON_LICENSE_SERVICE_URL",
  ]) {
    delete process.env[name];
  }
});

const check = (t: ReturnType<typeof backend>) => t.action(internal.team.refundList.check, {});
const plan = (t: ReturnType<typeof backend>) => t.run((ctx) => planFor(ctx));

describe("the daily refund list check", () => {
  test("a refunded key runs as Community after the check, and says why", async () => {
    const t = backend();
    expect((await plan(t)).features).toContain("client_review");

    expect(await check(t)).toBe("kept");
    expect(asked).toEqual(["https://license.takewon.com/licence/revocations"]);
    const after = await plan(t);
    expect(after.edition).toBe("community");
    expect(after.features).toEqual([]);
    expect(after.keyProblem).toBe(REFUNDED_KEY);
  });

  test("a key not on the list keeps its features", async () => {
    served = () => new Response(list(["lic_someone_else"]));
    const t = backend();
    expect(await check(t)).toBe("kept");
    expect((await plan(t)).edition).toBe("paid");
  });

  test("a bad signature, an error or an older list leaves the last good list", async () => {
    const t = backend();
    served = () => new Response(list(["lic_someone_else"], 1_765_000_000));
    expect(await check(t)).toBe("kept");

    const forger = "11".repeat(32);
    served = () => new Response(list([PAID.payload.lid], 1_765_100_000, forger));
    expect(await check(t)).toBe("failed");
    served = () => new Response("Down for maintenance", { status: 503 });
    expect(await check(t)).toBe("failed");
    served = () => new Response(list([PAID.payload.lid], 1_764_000_000));
    expect(await check(t)).toBe("unchanged");

    expect((await plan(t)).edition).toBe("paid");
  });

  test("asks the service set in TAKEWON_LICENSE_SERVICE_URL", async () => {
    process.env.TAKEWON_LICENSE_SERVICE_URL = "https://licence.example.test/";
    await check(backend());
    expect(asked).toEqual(["https://licence.example.test/licence/revocations"]);
  });

  test("makes no request when online checks are off, with no key, or with gates off", async () => {
    process.env.TAKEWON_LICENSE_ONLINE_CHECKS = "off";
    expect(await check(backend())).toBe("off");
    delete process.env.TAKEWON_LICENSE_ONLINE_CHECKS;

    delete process.env.TAKEWON_LICENSE_KEY;
    expect(await check(backend())).toBe("no_key");

    delete process.env.LICENSE_GATES;
    expect(await check(backend())).toBe("off");
    expect(asked).toEqual([]);
  });
});

describe("the refund list built into a release", () => {
  test("a release made after the refund runs the key as Community with no network", async () => {
    release.list = list([PAID.payload.lid]);
    process.env.TAKEWON_LICENSE_ONLINE_CHECKS = "off";
    const t = backend();
    const now = await plan(t);
    expect(now.edition).toBe("community");
    expect(now.keyProblem).toBe(REFUNDED_KEY);
    expect(asked).toEqual([]);
  });

  test("counts together with the list from the daily check", async () => {
    release.list = list(["lic_someone_else"]);
    const t = backend();
    expect((await plan(t)).edition).toBe("paid");
    await check(t);
    expect((await plan(t)).edition).toBe("community");
  });

  test("a built-in list with a bad signature is ignored", async () => {
    release.list = list([PAID.payload.lid], 1_765_000_000, "22".repeat(32));
    expect((await plan(backend())).edition).toBe("paid");
  });
});
