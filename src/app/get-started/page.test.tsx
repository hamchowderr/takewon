import { api } from "@convex/_generated/api";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { answerQuery } from "@/test/convex";
import { TEAM } from "@/test/render";

import GetStartedPage from "./page";

vi.mock("@/lib/use-team", () => ({
  useTeam: () => ({ status: "ready", user: { id: "u1", name: "Dana Reyes" }, team: TEAM }),
}));
vi.mock("@/lib/use-guard-redirect", () => ({ useGuardRedirect: () => {} }));
// Both sets of screens have their own tests.
vi.mock("@/components/onboarding/business-questions", () => ({
  BusinessQuestions: ({ onDone }: { onDone: () => void }) => (
    <button type="button" onClick={onDone}>
      Business questions
    </button>
  ),
}));
vi.mock("@/components/onboarding/content-goals-flow", () => ({
  ContentGoalsFlow: ({ stepsBefore = 0 }: { stepsBefore?: number }) => (
    <p>Goals from step {stepsBefore + 1}</p>
  ),
}));

beforeEach(() => {
  answerQuery(api.integrations.toolkitConnections.list, []);
});

describe("getting started for a team that set up before", () => {
  test("asks about the business first when it was never asked", () => {
    answerQuery(api.team.business.get, { answered: false, canEdit: true });
    render(<GetStartedPage />);
    fireEvent.click(screen.getByRole("button", { name: "Business questions" }));
    expect(screen.getByText("Goals from step 5")).toBeTruthy();
  });

  test("goes straight to what the team makes once the business was answered", () => {
    answerQuery(api.team.business.get, { answered: true, canEdit: true });
    render(<GetStartedPage />);
    expect(screen.queryByRole("button", { name: "Business questions" })).toBeNull();
    expect(screen.getByText("Goals from step 1")).toBeTruthy();
  });

  test("a member who cannot answer for the team is not asked", () => {
    answerQuery(api.team.business.get, { answered: false, canEdit: false });
    render(<GetStartedPage />);
    expect(screen.getByText("Goals from step 1")).toBeTruthy();
  });
});
