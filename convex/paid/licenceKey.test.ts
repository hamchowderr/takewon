import { afterEach, describe, expect, test, vi } from "vitest";
import { type LicencePayload, signKey } from "@takewon/license";
import vectors from "../../packages/license/test/vectors.json";
import { api } from "../_generated/api";
import { createAuthOptions } from "../auth";
import { currentPlan, hasFeature, licenseEdition } from "../lib/plan";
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
  delete process.env.LICENSE_GATES;
  delete process.env.TAKEWON_LICENSE_KEY;
  delete process.env.TAKEWON_EDITION;
});

function gatesOn(key?: string) {
  process.env.LICENSE_GATES = "on";
  if (key) process.env.TAKEWON_LICENSE_KEY = key;
}

function organizationOptions() {
  const options = createAuthOptions({} as never) as {
    plugins: { id: string; options: { membershipLimit?: number; organizationLimit?: number } }[];
  };
  return options.plugins.find((plugin) => plugin.id === "organization")!.options;
}

async function shareReview() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team]);
  const reviewId = await maya.as.mutation(api.reviews.create, {
    organizationId: team,
    title: "Weekly clips",
    urls: ["https://files.example/opening_hello.mp4"],
  });
  return maya.as.mutation(api.paid.reviewShares.set, {
    reviewId,
    allowVerdict: true,
    showTeamComments: false,
  });
}

describe("a licence key in TAKEWON_LICENSE_KEY", () => {
  test("a paid key unlocks every paid feature and lifts the team limits", async () => {
    gatesOn(paidKey);
    expect(licenseEdition()).toBe("paid");
    expect(hasFeature("client_review")).toBe(true);
    expect(hasFeature("sharing")).toBe(true);
    expect(currentPlan().holder).toEqual({ name: "Test Buyer", email: "buyer@example.com" });
    expect(currentPlan().updatesUntil).toBe(vectors.keys.paid.payload.updatesUntil);
    expect(organizationOptions()).toMatchObject({ membershipLimit: 100, organizationLimit: undefined });
    await expect(shareReview()).resolves.toBeTruthy();
  });

  test("a registered key unlocks only the free extras", async () => {
    gatesOn(registeredKey);
    expect(licenseEdition()).toBe("registered");
    expect(hasFeature("automation_folders")).toBe(true);
    expect(hasFeature("client_review")).toBe(false);
    expect(organizationOptions()).toMatchObject({ membershipLimit: 1, organizationLimit: 1 });
    await expect(shareReview()).rejects.toThrow(/Client Review needs a takewon licence key/);
  });

  test("a changed key runs the copy as Community and says why", () => {
    gatesOn(`${paidKey.slice(0, -2)}AA`);
    const plan = currentPlan();
    expect(plan.edition).toBe("community");
    expect(plan.features).toEqual([]);
    expect(plan.keyProblem).toMatch(/isn't valid/);
  });

  test("a new key takes effect on the next call, with no restart", () => {
    gatesOn(registeredKey);
    expect(hasFeature("approvals")).toBe(false);
    process.env.TAKEWON_LICENSE_KEY = paidKey;
    expect(hasFeature("approvals")).toBe(true);
    delete process.env.TAKEWON_LICENSE_KEY;
    expect(hasFeature("approvals")).toBe(false);
  });

  test("the key only counts for features it lists", () => {
    const payload = { ...vectors.keys.paid.payload, features: ["sharing"] } as LicencePayload;
    gatesOn(signKey(payload, vectors.privateKey));
    expect(hasFeature("sharing")).toBe(true);
    expect(hasFeature("client_review")).toBe(false);
  });

  test("quotas in the key override the edition's", () => {
    const payload = { ...vectors.keys.paid.payload, quotas: { membersPerTeam: 5 } } as LicencePayload;
    gatesOn(signKey(payload, vectors.privateKey));
    expect(organizationOptions().membershipLimit).toBe(5);
  });

  test("the hosted edition keeps every feature on without a key", () => {
    process.env.TAKEWON_EDITION = "hosted";
    gatesOn();
    expect(licenseEdition()).toBe("paid");
    expect(hasFeature("client_review")).toBe(true);
  });
});
