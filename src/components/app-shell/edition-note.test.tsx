import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { AppSidebar } from "@/components/app-shell/app-sidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TeamContext } from "@/lib/team-context";
import { TEAM } from "@/test/render";

vi.mock("next/navigation", async () => ({
  ...(await import("@/test/convex")).nextNavigation,
  usePathname: () => "/",
}));

function sidebar(edition: "Hosted" | "Self-hosted") {
  return render(
    <TeamContext.Provider value={TEAM}>
      <TooltipProvider>
        <SidebarProvider>
          <AppSidebar
            teamName={TEAM.name}
            edition={edition}
            user={{ name: "Ana Reyes", email: "ana@example.test", image: null }}
          />
        </SidebarProvider>
      </TooltipProvider>
    </TeamContext.Provider>,
  );
}

async function openTeamMenu() {
  const button = screen.getByRole("button", { name: `${TEAM.name}, switch team` });
  fireEvent.pointerDown(button, { button: 0, ctrlKey: false });
  return screen.findByRole("group", { name: /Hosted|Self-hosted/ });
}

describe("the Hosted label under the team name", () => {
  test("opens a note on what hosted means, with the self-hosting guide and the licence", async () => {
    sidebar("Hosted");
    const note = await openTeamMenu();
    expect(note).toHaveAccessibleName("Hosted");
    expect(note).toHaveTextContent(/on your own computer, or on a server you own/);
    expect(screen.getByRole("menuitem", { name: /Running takewon Yourself/ })).toHaveAttribute(
      "href",
      "https://github.com/hamchowderr/takewon/blob/main/docs/self-hosting.md",
    );
    expect(screen.getByRole("menuitem", { name: /The Licence/ })).toHaveAttribute(
      "href",
      "https://github.com/hamchowderr/takewon/blob/main/docs/licensing.md",
    );
  });

  test("on a self-hosted copy, says the team runs it", async () => {
    sidebar("Self-hosted");
    const note = await openTeamMenu();
    expect(note).toHaveAccessibleName("Self-hosted");
    expect(screen.getByRole("menuitem", { name: /The Licence/ })).toBeInTheDocument();
  });
});
