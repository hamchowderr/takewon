import { afterEach, describe, expect, test } from "vitest";
import { api } from "../_generated/api";
import { hasFeature, licenseEdition, requireFeature } from "../lib/plan";
import { addPerson, addTeam, backend } from "../test.setup";

afterEach(() => {
  delete process.env.LICENSE_GATES;
});

async function review() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team]);
  const reviewId = await maya.as.mutation(api.reviews.create, {
    organizationId: team,
    title: "Weekly clips",
    urls: ["https://files.example/opening_hello.mp4"],
  });
  return { maya, reviewId };
}

describe("the paid-feature gate", () => {
  test("is open for everyone until gates are switched on", async () => {
    expect(licenseEdition()).toBe("paid");
    expect(hasFeature("client_review")).toBe(true);
    expect(() => requireFeature("client_review")).not.toThrow();
    const { maya, reviewId } = await review();
    const token = await maya.as.mutation(api.paid.reviewShares.set, {
      reviewId,
      allowVerdict: true,
      showTeamComments: false,
    });
    expect(token).toBeTruthy();
  });

  test("with gates on, a copy without a key runs as Community and can't share reviews", async () => {
    process.env.LICENSE_GATES = "on";
    expect(licenseEdition()).toBe("community");
    expect(hasFeature("automation_folders")).toBe(false);
    const { maya, reviewId } = await review();
    await expect(
      maya.as.mutation(api.paid.reviewShares.set, {
        reviewId,
        allowVerdict: true,
        showTeamComments: false,
      }),
    ).rejects.toThrow(/Client Review needs a Takewon licence key/);
  });
});
