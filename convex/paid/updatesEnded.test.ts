import { afterEach, describe, expect, test, vi } from "vitest";
import vectors from "../../packages/license/test/vectors.json";
import { api } from "../_generated/api";
import { createAuthOptions } from "../auth";
import { planFor } from "../lib/plan";
import { addPerson, addTeam, backend } from "../test.setup";

// A paid key's updates run until updatesUntil. A version released after that keeps the
// copy's data but leaves the key's paid features off; every version from before keeps them.

vi.mock("@takewon/license", async (original) => {
  const { default: v } = await import("../../packages/license/test/vectors.json");
  return {
    ...(await original<typeof import("@takewon/license")>()),
    PUBLIC_KEYS: { [v.kid]: v.publicKey },
  };
});

// The release date written into a built version (scripts/stamp-build-date.mjs).
const build = vi.hoisted(() => ({ date: null as number | null }));
vi.mock("../lib/buildDate", () => ({
  get BUILD_DATE() {
    return build.date;
  },
}));

const UPDATES_UNTIL = vectors.keys.paid.payload.updatesUntil; // Dec 4, 2026
const DAY = 24 * 60 * 60;

afterEach(() => {
  build.date = null;
  delete process.env.LICENSE_GATES;
  delete process.env.TAKEWON_LICENSE_KEY;
});

function copyWithKey(key: string) {
  process.env.LICENSE_GATES = "on";
  process.env.TAKEWON_LICENSE_KEY = key;
}

async function copy() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const rosa = await addPerson(t, "Rosa Diaz", [team], "owner");
  const reviewId = await rosa.as.mutation(api.review.reviews.create, {
    organizationId: team,
    title: "Weekly clips",
    urls: ["https://files.example/opening_hello.mp4"],
  });
  const share = () =>
    rosa.as.mutation(api.paid.reviewShares.set, {
      reviewId,
      allowVerdict: true,
      showTeamComments: false,
    });
  return { t, team, rosa, reviewId, share };
}

async function inviteRefusal(t: ReturnType<typeof backend>) {
  return t.run(async (ctx) => {
    const options = createAuthOptions(ctx as never) as unknown as {
      plugins: {
        id: string;
        options: { organizationHooks: { beforeCreateInvitation: () => Promise<void> } };
      }[];
    };
    const hooks = options.plugins.find((plugin) => plugin.id === "organization")!.options
      .organizationHooks;
    return hooks.beforeCreateInvitation().then(
      () => null,
      (error: Error) => error.message,
    );
  });
}

describe("a paid key whose updates ended", () => {
  test("a version released on or before the last day keeps every paid feature", async () => {
    build.date = UPDATES_UNTIL;
    copyWithKey(vectors.keys.paid.key);
    const { t, share } = await copy();
    const plan = await t.run((ctx) => planFor(ctx));
    expect(plan.features).toContain("client_review");
    expect(plan.updatesEnded).toBeNull();
    await expect(share()).resolves.toBeTruthy();
  });

  test("a later version keeps the data but leaves the paid features off, and says why", async () => {
    build.date = UPDATES_UNTIL + DAY;
    copyWithKey(vectors.keys.paid.key);
    const { t, rosa, reviewId, share } = await copy();
    const plan = await t.run((ctx) => planFor(ctx));
    expect(plan.edition).toBe("paid");
    expect(plan.features).toEqual([]);
    expect(plan.quotas.membersPerTeam).toBe(1);
    expect(plan.updatesEnded).toBe(UPDATES_UNTIL);
    expect(plan.lockedByUpdates).toContain("client_review");

    await expect(share()).rejects.toThrow(
      /Client Review is off in this version of takewon: it came out after your licence key's updates ended on Dec 4, 2026\. Install a version released on or before Dec 4, 2026, or renew updates\./,
    );
    expect(await inviteRefusal(t)).toMatch(/Team Members and Sharing is off in this version/);
    // Nothing is taken away: the review is still there.
    const review = await rosa.as.query(api.review.reviews.get, { reviewId });
    expect(review?.title).toBe("Weekly clips");
  });

  test("the Plan page hears which features this version leaves off", async () => {
    build.date = UPDATES_UNTIL + DAY;
    copyWithKey(vectors.keys.paid.key);
    const { rosa } = await copy();
    const view = await rosa.as.query(api.licence.licence.get, {});
    expect(view?.updatesEnded).toBe(UPDATES_UNTIL);
    expect(view?.lockedByUpdates).toContain("sharing");
    expect(view?.key.edition).toBe("paid");
  });

  test("a key with updates for good, or a copy run from a clone, is never locked", async () => {
    build.date = UPDATES_UNTIL + 365 * DAY;
    copyWithKey(vectors.keys.registered.key);
    const registered = await copy();
    const plan = await registered.t.run((ctx) => planFor(ctx));
    expect(plan.features).toContain("automation_folders");
    expect(plan.updatesEnded).toBeNull();

    build.date = null;
    copyWithKey(vectors.keys.paid.key);
    const clone = await copy();
    await expect(clone.share()).resolves.toBeTruthy();
  });
});
