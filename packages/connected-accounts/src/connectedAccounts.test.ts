/// <reference types="vite/client" />
import { anyApi } from "convex/server";
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";

import schema from "./test-app/schema.js";
import { register } from "./test.js";

const modules = import.meta.glob(["./test-app/**/*.ts"]);
const account = anyApi.account!;

function backend() {
  const t = convexTest(schema, modules);
  register(t);
  return t;
}

async function withToken(expiresAt: number | null) {
  const t = backend();
  await t.mutation(account.store, { key: "zoom:1", accessToken: "token-0", expiresAt });
  return t;
}

const renewals = async (t: ReturnType<typeof backend>) =>
  (await t.query(account.read, { key: "zoom:1" }))?.renewals;

describe("connected accounts", () => {
  test("two calls that find the token expired renew it once and get the same new token", async () => {
    const t = await withToken(Date.now() - 1_000);
    const [first, second] = await Promise.all([
      t.action(account.token, { key: "zoom:1", renewMs: 50 }),
      t.action(account.token, { key: "zoom:1", renewMs: 50 }),
    ]);
    expect(await renewals(t)).toBe(1);
    expect(first?.accessToken).toBe("token-1");
    expect(second?.accessToken).toBe("token-1");
  });

  test("a token with time left is handed out without renewing", async () => {
    const t = await withToken(Date.now() + 60 * 60_000);
    expect(await t.action(account.token, { key: "zoom:1" })).toMatchObject({
      accessToken: "token-0",
    });
    expect(await renewals(t)).toBe(0);
  });

  test("a token about to run out is renewed ahead of time", async () => {
    const t = await withToken(Date.now() + 30_000);
    expect((await t.action(account.token, { key: "zoom:1" }))?.accessToken).toBe("token-1");
  });

  test("a call can ask for more time left than the client's margin", async () => {
    const t = await withToken(Date.now() + 30 * 60_000);
    expect((await t.action(account.token, { key: "zoom:1" }))?.accessToken).toBe("token-0");
    const longer = await t.action(account.token, { key: "zoom:1", marginMs: 50 * 60_000 });
    expect(longer?.accessToken).toBe("token-1");
  });

  test("a token with no end date is never renewed", async () => {
    const t = await withToken(null);
    expect((await t.action(account.token, { key: "zoom:1" }))?.accessToken).toBe("token-0");
    expect(await renewals(t)).toBe(0);
  });

  test("an account that is gone gives null", async () => {
    const t = backend();
    expect(await t.action(account.token, { key: "zoom:1" })).toBeNull();
  });

  test("a failed renewal frees the lease, so the next call can try again", async () => {
    const t = await withToken(Date.now() - 1_000);
    await expect(t.action(account.token, { key: "zoom:1", failRenewal: true })).rejects.toThrow(
      "refused",
    );
    expect((await t.action(account.token, { key: "zoom:1" }))?.accessToken).toBe("token-1");
  });

  test("a lease left by a renewal that crashed is taken over once it runs out", async () => {
    const t = await withToken(Date.now() - 1_000);
    expect(await t.mutation(account.takeLease, { key: "zoom:1", leaseMs: 100 })).toMatchObject({
      lease: expect.any(String),
    });
    expect((await t.action(account.token, { key: "zoom:1" }))?.accessToken).toBe("token-1");
    expect(await renewals(t)).toBe(1);
  });

  test("accounts renew independently", async () => {
    const t = await withToken(Date.now() - 1_000);
    await t.mutation(account.store, {
      key: "dropbox:1",
      accessToken: "token-0",
      expiresAt: Date.now() - 1_000,
    });
    await t.mutation(account.takeLease, { key: "zoom:1", leaseMs: 60_000 });
    expect((await t.action(account.token, { key: "dropbox:1" }))?.accessToken).toBe("token-1");
  });

  test("a renewal that outlives its lease saves nothing over the one that took over", async () => {
    const t = await withToken(Date.now() - 1_000);
    // The lease is 2 s here; the first renewal's provider answers after 2.3 s.
    const slow = t.action(account.token, { key: "zoom:1", renewMs: 2_300 });
    await new Promise((done) => setTimeout(done, 50));
    const next = await t.action(account.token, { key: "zoom:1" });
    expect(next?.accessToken).toBe("token-1");
    await expect(slow).rejects.toThrow("Lease lost");
    expect(await renewals(t)).toBe(1);
  });

  test("a renewal that stored past its lease is reported, not handed out", async () => {
    const t = await withToken(Date.now() - 1_000);
    const slow = t.action(account.token, { key: "zoom:1", renewMs: 2_300, ignoreLease: true });
    await new Promise((done) => setTimeout(done, 50));
    await t.action(account.token, { key: "zoom:1" });
    await expect(slow).rejects.toThrow("ran past its lease");
  });

  test("a lease is refused while another renewal holds it", async () => {
    const t = backend();
    await t.mutation(account.takeLease, { key: "zoom:1", leaseMs: 60_000 });
    expect(await t.mutation(account.takeLease, { key: "zoom:1", leaseMs: 60_000 })).toMatchObject({
      lease: null,
      heldForMs: expect.any(Number),
    });
  });
});
