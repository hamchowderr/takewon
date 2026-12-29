import { afterEach, describe, expect, test, vi } from "vitest";
import { type LicencePayload, signKey } from "@takewon/license";
import vectors from "../../packages/license/test/vectors.json";
import { api } from "../_generated/api";
import { createAuthOptions } from "../auth";
import { hasFeature, planFor } from "../lib/plan";
import { addPerson, addTeam, backend } from "../test.setup";

// The app trusts only its built-in public keys; these tests trust the test key pair instead.
vi.mock("@takewon/license", async (original) => {
  const { default: v } = await import("../../packages/license/test/vectors.json");
  return {
    ...(await original<typeof import("@takewon/license")>()),
    PUBLIC_KEYS: { [v.kid]: v.publicKey },
  };
});

const paidKey = vectors.keys.paid.key;
const registeredKey = vectors.keys.registered.key;

afterEach(() => {
  delete process.env.TAKEWON_LICENSE_KEY;
  delete process.env.TAKEWON_EDITION;
  delete process.env.OPERATOR_EMAILS;
});

/** A self-hosted copy, with the key on the server when one is given. */
function selfHosted(key?: string) {
  if (key) process.env.TAKEWON_LICENSE_KEY = key;
}

type Backend = ReturnType<typeof backend>;

/** The copy's plan, read the way every gated function reads it. */
const plan = (t: Backend) => t.run((ctx) => planFor(ctx));
const has = (t: Backend, feature: Parameters<typeof hasFeature>[1]) =>
  t.run((ctx) => hasFeature(ctx, feature));

async function membershipLimit(t: Backend) {
  return t.run(async (ctx) => {
    const options = createAuthOptions(ctx as never) as unknown as {
      plugins: { id: string; options: { membershipLimit: () => Promise<number> } }[];
    };
    return options.plugins
      .find((plugin) => plugin.id === "organization")!
      .options.membershipLimit();
  });
}

/** A copy whose first account, the owner, is Rosa; Maya joins later. */
async function copy() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const rosa = await addPerson(t, "Rosa Diaz", [team], "owner");
  const maya = await addPerson(t, "Maya Ortiz", [team]);
  return { t, team, rosa, maya };
}

async function shareReview(
  t: Backend,
  team: string,
  person: Awaited<ReturnType<typeof addPerson>>,
) {
  const reviewId = await person.as.mutation(api.review.reviews.create, {
    organizationId: team,
    title: "Weekly clips",
    urls: ["https://files.example/opening_hello.mp4"],
  });
  return person.as.mutation(api.paid.reviewShares.set, {
    reviewId,
    allowVerdict: true,
    showTeamComments: false,
  });
}

describe("a licence key in TAKEWON_LICENSE_KEY", () => {
  test("a paid key unlocks every paid feature and lifts the team limits", async () => {
    selfHosted(paidKey);
    const { t, team, rosa } = await copy();
    const current = await plan(t);
    expect(current.edition).toBe("paid");
    expect(current.holder).toEqual({ name: "Test Buyer", email: "buyer@example.com" });
    expect(current.updatesUntil).toBe(vectors.keys.paid.payload.updatesUntil);
    expect(current.keySource).toBe("setting");
    expect(await has(t, "sharing")).toBe(true);
    expect(await membershipLimit(t)).toBe(100);
    await expect(shareReview(t, team, rosa)).resolves.toBeTruthy();
  });

  test("a registered key unlocks only the free extras", async () => {
    selfHosted(registeredKey);
    const { t, team, rosa } = await copy();
    expect((await plan(t)).edition).toBe("registered");
    expect(await has(t, "automation_folders")).toBe(true);
    expect(await has(t, "client_review")).toBe(false);
    expect(await membershipLimit(t)).toBe(1);
    await expect(shareReview(t, team, rosa)).rejects.toThrow(
      /Client Review needs a takewon licence key/,
    );
  });

  test("a changed key runs the copy as Community and says why", async () => {
    selfHosted(`${paidKey.slice(0, -2)}AA`);
    const { t } = await copy();
    const current = await plan(t);
    expect(current.edition).toBe("community");
    expect(current.features).toEqual([]);
    expect(current.keyProblem).toMatch(/isn't valid/);
  });

  test("the key only counts for features it lists", async () => {
    const payload = { ...vectors.keys.paid.payload, features: ["sharing"] } as LicencePayload;
    selfHosted(signKey(payload, vectors.privateKey));
    const { t } = await copy();
    expect(await has(t, "sharing")).toBe(true);
    expect(await has(t, "client_review")).toBe(false);
  });

  test("quotas in the key override the edition's", async () => {
    const payload = {
      ...vectors.keys.paid.payload,
      quotas: { membersPerTeam: 5 },
    } as LicencePayload;
    selfHosted(signKey(payload, vectors.privateKey));
    const { t } = await copy();
    expect(await membershipLimit(t)).toBe(5);
  });

  test("the hosted edition keeps every feature on without a key", async () => {
    process.env.TAKEWON_EDITION = "hosted";
    selfHosted();
    const { t } = await copy();
    expect((await plan(t)).edition).toBe("paid");
    expect(await has(t, "client_review")).toBe(true);
  });
});

describe("a licence key pasted on the Plan page", () => {
  test("the copy's first account saves a key, and the next call runs as its edition", async () => {
    selfHosted(registeredKey);
    const { t, team, rosa } = await copy();
    expect(await rosa.as.mutation(api.licence.licence.setKey, { key: `  ${paidKey}\n` })).toEqual({
      edition: "paid",
    });
    const current = await plan(t);
    expect(current.edition).toBe("paid");
    expect(current.keySource).toBe("app");
    await expect(shareReview(t, team, rosa)).resolves.toBeTruthy();
  });

  test("a pasted key wins over the setting, and removing it falls back to the setting", async () => {
    selfHosted(registeredKey);
    const { t, rosa } = await copy();
    await rosa.as.mutation(api.licence.licence.setKey, { key: paidKey });
    expect((await plan(t)).edition).toBe("paid");
    await rosa.as.mutation(api.licence.licence.removeKey, {});
    const current = await plan(t);
    expect(current.edition).toBe("registered");
    expect(current.keySource).toBe("setting");
  });

  test("a key that doesn't check out is refused with why, and nothing is saved", async () => {
    selfHosted();
    const { t, rosa } = await copy();
    await expect(
      rosa.as.mutation(api.licence.licence.setKey, { key: `${paidKey.slice(0, -2)}AA` }),
    ).rejects.toThrow(/isn't valid/);
    await expect(rosa.as.mutation(api.licence.licence.setKey, { key: "hello" })).rejects.toThrow(
      /isn't a takewon licence key/,
    );
    expect((await plan(t)).keySource).toBeNull();
  });

  test("anyone but the copy's owner is refused, and sees no holder", async () => {
    selfHosted(paidKey);
    const { maya, rosa } = await copy();
    await expect(maya.as.mutation(api.licence.licence.setKey, { key: paidKey })).rejects.toThrow(
      /Only the person who runs this copy/,
    );
    await expect(maya.as.mutation(api.licence.licence.removeKey, {})).rejects.toThrow(
      /Only the person who runs this copy/,
    );
    const seenByMaya = await maya.as.query(api.licence.licence.get, {});
    expect(seenByMaya).toMatchObject({ edition: "paid", canChange: false });
    expect(seenByMaya?.key.holder).toBeNull();
    const seenByRosa = await rosa.as.query(api.licence.licence.get, {});
    expect(seenByRosa).toMatchObject({
      canChange: true,
      key: { source: "setting", edition: "paid" },
    });
    expect(seenByRosa?.key.holder).toEqual({ name: "Test Buyer", email: "buyer@example.com" });
  });

  test("with OPERATOR_EMAILS set, the operator owns the key, not the first account", async () => {
    selfHosted();
    process.env.OPERATOR_EMAILS = "maya.ortiz@example.test";
    const { t, maya, rosa } = await copy();
    await expect(rosa.as.mutation(api.licence.licence.setKey, { key: paidKey })).rejects.toThrow(
      /Only the person who runs this copy/,
    );
    await maya.as.mutation(api.licence.licence.setKey, { key: paidKey });
    expect((await plan(t)).edition).toBe("paid");
  });

  test("on the hosted edition, every feature stays on and the page still shows the key", async () => {
    process.env.TAKEWON_EDITION = "hosted";
    const { rosa } = await copy();
    await rosa.as.mutation(api.licence.licence.setKey, { key: registeredKey });
    const seen = await rosa.as.query(api.licence.licence.get, {});
    expect(seen).toMatchObject({
      gates: false,
      edition: "paid",
      key: { source: "app", edition: "registered" },
    });
  });

  test("nobody signed in sees nothing", async () => {
    const { t } = await copy();
    expect(await t.query(api.licence.licence.get, {})).toBeNull();
  });
});
