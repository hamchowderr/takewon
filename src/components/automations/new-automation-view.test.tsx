import { api } from "@convex/_generated/api";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { DashboardTour } from "@/components/app-shell/dashboard-tour";
import { SidebarProvider } from "@/components/ui/sidebar";
import { answerQuery, mutationOf, place, replaced, toastError } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { NewAutomationView } from "./new-automation-view";
import { missingTourTargets } from "@/test/tours";
import { NEW_AUTOMATION_TOUR } from "./new-automation-tour";

// Starting an automation happens on a page of its own, not in a window over the list.
describe("the new automation page", () => {
  test("goes back to the list, sliding the way back", () => {
    renderInApp(<NewAutomationView />);
    expect(screen.getByRole("heading", { name: "New automation" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to automations" })).toHaveAttribute(
      "href",
      "/automations",
    );
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  test("browsing a template saves nothing until it is used, with the name given", async () => {
    renderInApp(<NewAutomationView />);
    const user = userEvent.setup();
    mutationOf(api.automations.automations.create).mockResolvedValueOnce("auto_5");
    await user.click(screen.getAllByRole("button", { name: /Clips For Social/ })[0]);
    await user.click(screen.getByRole("button", { name: "Back to templates" }));
    await user.click(screen.getAllByRole("button", { name: /Clips For Social/ })[0]);
    expect(mutationOf(api.automations.automations.create)).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText("Name"));
    await user.type(screen.getByLabelText("Name"), "Weekly Podcast Clips");
    await user.click(screen.getByRole("button", { name: "Use this template" }));
    expect(mutationOf(api.automations.automations.create)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      name: "Weekly Podcast Clips",
      starterId: "social-clips",
    });
    await waitFor(() =>
      expect(replaced).toHaveBeenCalledWith("/automations/auto_5", {
        transitionTypes: ["nav-forward"],
      }),
    );
  });

  test("an empty canvas is named, then made and opened in place of this page", async () => {
    renderInApp(<NewAutomationView />);
    const user = userEvent.setup();
    mutationOf(api.automations.automations.create).mockResolvedValueOnce("auto_7");
    await user.click(screen.getAllByRole("button", { name: /Empty canvas/ })[0]);
    expect(mutationOf(api.automations.automations.create)).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Name"), "Client Captions");
    await user.click(screen.getByRole("button", { name: "Create" }));
    expect(mutationOf(api.automations.automations.create)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      name: "Client Captions",
      starterId: undefined,
    });
    await waitFor(() =>
      expect(replaced).toHaveBeenCalledWith("/automations/auto_7", {
        transitionTypes: ["nav-forward"],
      }),
    );
  });

  test("says so when the automation could not be made", async () => {
    renderInApp(<NewAutomationView />);
    const user = userEvent.setup();
    mutationOf(api.automations.automations.create).mockRejectedValueOnce(new Error("offline"));
    await user.click(screen.getAllByRole("button", { name: /Empty canvas/ })[0]);
    await user.type(screen.getByLabelText("Name"), "Client Captions");
    await user.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(replaced).not.toHaveBeenCalled();
  });
});

describe("ready-mades shown first", () => {
  test("puts the ones for what the team makes before the rest", () => {
    answerQuery(api.storyboards.contentGoals.get, {
      kinds: ["podcast"],
      apps: [],
      answered: true,
      canEdit: true,
    });
    renderInApp(<NewAutomationView />);
    const forYou = screen.getByRole("region", { name: /^For what you make/ });
    expect(within(forYou).getByText("Podcast Master And Transcript")).toBeInTheDocument();
    expect(within(forYou).getByText("Clips That Follow The Speaker")).toBeInTheDocument();
  });

  test("opens the preview of the ready-made the address names", () => {
    place.search = "?template=webinar-highlights";
    renderInApp(<NewAutomationView />);
    expect(screen.getByRole("region", { name: "Webinar Highlights" })).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("Webinar Highlights");
  });
});

describe("the tour of a new automation", () => {
  test("has a place on the page for every part it points at", () => {
    renderInApp(<NewAutomationView />);
    expect(missingTourTargets(NEW_AUTOMATION_TOUR)).toEqual([]);
  });
});

describe("a template picked before the tour shows", () => {
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
  });

  test("the tour still opens by itself for someone who has not picked yet", async () => {
    answerQuery(api.team.tours.ended, false);
    renderInApp(
      <SidebarProvider>
        <DashboardTour>
          <NewAutomationView />
        </DashboardTour>
      </SidebarProvider>,
    );
    await act(async () => {});
    expect(document.querySelector("[data-tour-card]")).not.toBeNull();
  });

  test("keeps the tour from opening over a page on its way out", async () => {
    // Whether the tour was had is not known yet, as on a slow connection.
    answerQuery(api.team.tours.ended, undefined);
    let made: (id: string) => void = () => {};
    mutationOf(api.automations.automations.create).mockReturnValueOnce(
      new Promise<string>((resolve) => (made = resolve)),
    );
    const view = renderInApp(
      <SidebarProvider>
        <DashboardTour>
          <NewAutomationView />
        </DashboardTour>
      </SidebarProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: /Empty canvas/ })[0]);
    await user.type(screen.getByLabelText("Name"), "Client Captions");
    await user.click(screen.getByRole("button", { name: "Create" }));
    // The answer arrives while the automation is being made.
    answerQuery(api.team.tours.ended, false);
    view.rerender(
      <SidebarProvider>
        <DashboardTour>
          <NewAutomationView />
        </DashboardTour>
      </SidebarProvider>,
    );
    await act(async () => {});
    expect(document.querySelector("[data-tour-card]")).toBeNull();
    await act(async () => made("auto_8"));
    await waitFor(() =>
      expect(replaced).toHaveBeenCalledWith("/automations/auto_8", {
        transitionTypes: ["nav-forward"],
      }),
    );
  });
});
