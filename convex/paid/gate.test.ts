import { afterEach, describe, expect, test } from "vitest";
import type { AutomationNode } from "@takewon/automation-core";
import { api } from "../_generated/api";
import { automationProblem } from "../lib/automationRules";
import { EDITION_FEATURES, type Feature } from "@takewon/license";
import { hasFeature, planFor, requireFeature } from "../lib/plan";
import { addPerson, addTeam, backend } from "../test.setup";

afterEach(() => {
  delete process.env.TAKEWON_EDITION;
});

async function review() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team]);
  const reviewId = await maya.as.mutation(api.review.reviews.create, {
    organizationId: team,
    title: "Weekly clips",
    urls: ["https://files.example/opening_hello.mp4"],
  });
  return { t, maya, reviewId };
}

describe("the paid-feature gate", () => {
  test("is open on the hosted edition", async () => {
    process.env.TAKEWON_EDITION = "hosted";
    const { t, maya, reviewId } = await review();
    await t.run(async (ctx) => {
      expect((await planFor(ctx)).edition).toBe("paid");
      expect(await hasFeature(ctx, "client_review")).toBe(true);
      await expect(requireFeature(ctx, "client_review")).resolves.toBeUndefined();
    });
    const token = await maya.as.mutation(api.paid.reviewShares.set, {
      reviewId,
      allowVerdict: true,
      showTeamComments: false,
    });
    expect(token).toBeTruthy();
  });

  test("a self-hosted copy without a key runs as Community and can't share reviews", async () => {
    const { t, maya, reviewId } = await review();
    await t.run(async (ctx) => {
      expect((await planFor(ctx)).edition).toBe("community");
      expect(await hasFeature(ctx, "automation_folders")).toBe(false);
    });
    await expect(
      maya.as.mutation(api.paid.reviewShares.set, {
        reviewId,
        allowVerdict: true,
        showTeamComments: false,
      }),
    ).rejects.toThrow(/Client Review needs a takewon licence key/);
  });

  test("without the Approvals feature, an Approval step may not name reviewers, but a plain one still runs", () => {
    const approval = (input: Record<string, unknown>): AutomationNode[] => [
      { id: "approval", kind: "approval", input, position: { x: 0, y: 0 } } as AutomationNode,
    ];
    const problem = (input: Record<string, unknown>, features: readonly Feature[]) =>
      automationProblem({ kind: "webhook" }, approval(input), [], {}, features);
    expect(problem({ reviewers: ["ana"] }, EDITION_FEATURES.paid)).toBeNull();
    expect(problem({ reviewers: ["ana"] }, [])).toMatch(
      /named reviewers is part of Approvals, which needs a takewon licence key/,
    );
    expect(problem({}, [])).toBeNull();
  });
});
