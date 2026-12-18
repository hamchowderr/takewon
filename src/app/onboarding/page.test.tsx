import { api } from "@convex/_generated/api";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { actionOf, answerQuery, place, replaced } from "@/test/convex";
import { TEAM } from "@/test/render";

import OnboardingPage from "./page";

// The team is made, so these screens start at the brand, unless a test says it is not.
const who = vi.hoisted(() => ({ hasTeam: true }));
vi.mock("@/lib/use-team", () => ({
  useTeam: () => {
    const user = { id: "u1", name: "Dana Reyes", email: "dana@example.test" };
    return who.hasTeam ? { status: "ready", user, team: TEAM } : { status: "no-team", user };
  },
}));
vi.mock("@/components/onboarding/pending-invites.paid", () => ({
  PendingInvites: ({ otherwise }: { otherwise: React.ReactNode }) => <>{otherwise}</>,
}));
vi.mock("@/components/onboarding/create-team-form", () => ({
  CreateTeamForm: () => <p>Team form</p>,
}));
vi.mock("@/lib/use-guard-redirect", () => ({ useGuardRedirect: () => {} }));
// The brand form, the business questions and the content goals screens have their own tests.
vi.mock("@/components/onboarding/brand-step", () => ({
  BrandStep: () => <p>Brand form</p>,
}));
vi.mock("@/components/onboarding/business-questions", () => ({
  BusinessQuestions: ({ stepsBefore, onDone }: { stepsBefore: number; onDone: () => void }) => (
    <button type="button" onClick={onDone}>
      Business questions from step {stepsBefore + 1}
    </button>
  ),
}));
vi.mock("@/components/onboarding/content-goals-flow", () => ({
  ContentGoalsFlow: ({ hasToolkit, stepsBefore }: { hasToolkit: boolean; stepsBefore: number }) => (
    <p>
      {hasToolkit ? "Goals with a toolkit" : "Goals without a toolkit"} from step {stepsBefore + 1}
    </p>
  ),
}));

beforeEach(() => {
  who.hasTeam = true;
  answerQuery(api.integrations.toolkitConnections.list, []);
  answerQuery(api.team.teamSettings.get, { brand: null, music: null, canEdit: true });
  answerQuery(api.integrations.toolkitConnections.offersOurs, false);
  answerQuery(api.storyboards.contentGoals.get, {
    kinds: [],
    apps: [],
    answered: false,
    canEdit: true,
  });
});

const ours = { _id: "c1", ours: true, baseUrl: "https://media.example" };

describe("setting up never asks about a toolkit", () => {
  test("goes from the team straight to the brand, as step 2 of 10, then the business", () => {
    answerQuery(api.integrations.toolkitConnections.list, [ours]);
    answerQuery(api.integrations.toolkitConnections.offersOurs, true);
    render(<OnboardingPage />);
    expect(screen.getByRole("heading", { name: "Add your brand" })).toBeTruthy();
    expect(screen.getByText("Step 2 of 10")).toBeTruthy();
    expect(screen.queryByText(/Do You Have A Toolkit/)).toBeNull();
    expect(screen.queryByLabelText("Toolkit address")).toBeNull();
    expect(screen.queryByLabelText("API key")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    fireEvent.click(screen.getByRole("button", { name: "Business questions from step 3" }));
    expect(screen.getByText("Goals with a toolkit from step 7")).toBeTruthy();
  });

  test("a team already on ours is still setting up, so it is not sent home", () => {
    answerQuery(api.integrations.toolkitConnections.list, [ours]);
    answerQuery(api.integrations.toolkitConnections.offersOurs, true);
    render(<OnboardingPage />);
    expect(replaced).not.toHaveBeenCalled();
    expect(actionOf(api.integrations.toolkitConnections.connectOurs)).not.toHaveBeenCalled();
  });

  test("asks for ours once more when the team is not on it yet, and carries on", async () => {
    answerQuery(api.integrations.toolkitConnections.offersOurs, true);
    actionOf(api.integrations.toolkitConnections.connectOurs).mockRejectedValue(new Error("slow"));
    render(<OnboardingPage />);
    await waitFor(() =>
      expect(actionOf(api.integrations.toolkitConnections.connectOurs)).toHaveBeenCalledWith({
        organizationId: TEAM.id,
      }),
    );
    expect(actionOf(api.integrations.toolkitConnections.connectOurs)).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    fireEvent.click(screen.getByRole("button", { name: /Business questions/ }));
    // Ours is being connected, so the first upload is offered.
    expect(screen.getByText(/Goals with a toolkit/)).toBeTruthy();
  });

  test("on a copy that lends no toolkit, the goals end without an upload", () => {
    render(<OnboardingPage />);
    expect(actionOf(api.integrations.toolkitConnections.connectOurs)).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    fireEvent.click(screen.getByRole("button", { name: /Business questions/ }));
    expect(screen.getByText(/Goals without a toolkit/)).toBeTruthy();
  });
});

describe("teams that set up before", () => {
  test("old Connect your toolkit links go to Settings, under Toolkit", () => {
    place.search = "?toolkit=connect";
    render(<OnboardingPage />);
    expect(replaced).toHaveBeenCalledWith("/settings/toolkit");
    expect(screen.queryByLabelText("Toolkit address")).toBeNull();
  });

  test("a team that said what it makes goes straight to the dashboard", () => {
    answerQuery(api.storyboards.contentGoals.get, {
      kinds: ["podcast"],
      apps: [],
      answered: true,
      canEdit: true,
    });
    render(<OnboardingPage />);
    expect(replaced).toHaveBeenCalledWith("/");
  });

  test("a team that connected its own toolkit partway through carries on setting up", () => {
    answerQuery(api.integrations.toolkitConnections.list, [
      { _id: "c1", ours: false, baseUrl: "https://toolkit.example" },
    ]);
    render(<OnboardingPage />);
    expect(replaced).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Add your brand" })).toBeTruthy();
  });
});

describe("someone without a team", () => {
  test("names a team first, as step 1 of 10", () => {
    who.hasTeam = false;
    render(<OnboardingPage />);
    expect(screen.getByRole("heading", { name: "Name your team" })).toBeTruthy();
    expect(screen.getByText("Step 1 of 10")).toBeTruthy();
    expect(screen.getByText("Team form")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Add your brand" })).toBeNull();
  });
});
