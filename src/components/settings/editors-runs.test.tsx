import { api } from "@convex/_generated/api";
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { answerQuery, mutationOf, resetConvex } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { EditorsCard } from "./editors-card";
import { RunsSettings } from "./runs-settings";

vi.mock("convex/react", async () => (await import("@/test/convex")).convexReact);
vi.mock("sonner", async () => (await import("@/test/convex")).sonner);
vi.mock("next/navigation", async () => ({
  ...(await import("@/test/convex")).nextNavigation,
  usePathname: () => "/settings/toolkit",
}));

const SETTINGS = {
  canEdit: true,
  maxParallelJobs: 2,
  mostAllowed: 20,
  stepRetries: 3,
  mostRetries: 10,
  aiLimit: null,
  aiLimitRange: { min: 0.05, max: 100 },
  clearInBetweenDays: null,
  clearInBetweenRange: { min: 1, max: 365, usual: 30 },
  brand: {},
};

describe("Video editors", () => {
  beforeEach(() => resetConvex());

  test("each editor is a row with a switch, and turning one on saves it", () => {
    const save = mutationOf(api.team.teamSettings.setEditors);
    renderInApp(<EditorsCard editors={["premiere"]} canEdit />);
    const premiere = screen.getByRole("switch", { name: "Premiere Pro" });
    expect(premiere).toBeChecked();
    expect(screen.getByText(/CapCut cannot open a timeline/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: /DaVinci Resolve/ }));
    expect(save).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      editors: ["premiere", "resolve"],
    });
  });

  test("someone who cannot change them sees them switched off for editing", () => {
    renderInApp(<EditorsCard editors={[]} canEdit={false} />);
    for (const toggle of screen.getAllByRole("switch")) expect(toggle).toBeDisabled();
    expect(screen.getByText("Only a team owner or admin can change this.")).toBeInTheDocument();
  });
});

describe("Runs", () => {
  beforeEach(() => resetConvex());

  test("each setting is a row; Save shows only once its number is changed", async () => {
    answerQuery(api.team.teamSettings.get, SETTINGS);
    const setLimit = mutationOf(api.team.teamSettings.setMaxParallelJobs);
    renderInApp(<RunsSettings />);
    const jobs = screen.getByLabelText("Jobs at Once");
    expect(jobs).toHaveValue(2);
    expect(screen.getByLabelText("Tries After a Failure")).toHaveValue(3);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();

    fireEvent.change(jobs, { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(setLimit).toHaveBeenCalledWith({ organizationId: TEAM.id, maxParallelJobs: 4 });
  });

  test("the limit for AI reads No limit when blank, and saves dollars as typed", () => {
    answerQuery(api.team.teamSettings.get, SETTINGS);
    const save = mutationOf(api.team.teamSettings.setAiLimit);
    renderInApp(<RunsSettings />);
    const limit = screen.getByLabelText("Limit for AI per Run");
    expect(limit).toHaveValue("");
    expect(limit).toHaveAttribute("placeholder", "No limit");
    expect(screen.getByText(/ask the AI once for each video/)).toBeInTheDocument();
    fireEvent.change(limit, { target: { value: "0.75" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith({ organizationId: TEAM.id, dollars: 0.75 });
  });

  test("clearing a saved limit saves no limit", () => {
    answerQuery(api.team.teamSettings.get, { ...SETTINGS, aiLimit: 2 });
    const save = mutationOf(api.team.teamSettings.setAiLimit);
    renderInApp(<RunsSettings />);
    const limit = screen.getByLabelText("Limit for AI per Run");
    expect(limit).toHaveValue("2.00");
    fireEvent.change(limit, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith({ organizationId: TEAM.id, dollars: null });
  });

  test("clearing in-between files is off, and switching it on keeps them 30 days", () => {
    answerQuery(api.team.teamSettings.get, SETTINGS);
    const save = mutationOf(api.team.teamSettings.setClearInBetween);
    renderInApp(<RunsSettings />);
    const toggle = screen.getByRole("switch", { name: "Clear In-Between Files" });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(/Off: nothing is ever taken away/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Keep Them For")).toBeNull();
    fireEvent.click(toggle);
    expect(save).toHaveBeenCalledWith({ organizationId: TEAM.id, days: 30 });
  });

  test("when on, the days can be changed", () => {
    answerQuery(api.team.teamSettings.get, { ...SETTINGS, clearInBetweenDays: 30 });
    const save = mutationOf(api.team.teamSettings.setClearInBetween);
    renderInApp(<RunsSettings />);
    const days = screen.getByLabelText("Keep Them For");
    expect(days).toHaveValue(30);
    fireEvent.change(days, { target: { value: "14" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith({ organizationId: TEAM.id, days: 14 });
  });

  test("switching it off saves off", () => {
    answerQuery(api.team.teamSettings.get, { ...SETTINGS, clearInBetweenDays: 30 });
    const save = mutationOf(api.team.teamSettings.setClearInBetween);
    renderInApp(<RunsSettings />);
    fireEvent.click(screen.getByRole("switch", { name: "Clear In-Between Files" }));
    expect(save).toHaveBeenCalledWith({ organizationId: TEAM.id, days: null });
  });

  test("someone who cannot change them gets no Save and is told why", () => {
    answerQuery(api.team.teamSettings.get, { ...SETTINGS, canEdit: false });
    renderInApp(<RunsSettings />);
    expect(screen.getByLabelText("Jobs at Once")).toBeDisabled();
    expect(screen.getByLabelText("Limit for AI per Run")).toBeDisabled();
    expect(screen.getByText("Only a team owner or admin can change these.")).toBeInTheDocument();
  });
});
