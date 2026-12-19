import { api } from "@convex/_generated/api";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { answerQuery, mutationOf } from "@/test/convex";
import { openTab, renderInApp, TEAM } from "@/test/render";

import { AgentView } from "./agent-view";
import { clientLine } from "./knowledge-tab";
import type { TryFocus } from "./try-it-panel";

vi.mock("convex/react", async () => (await import("@/test/convex")).convexReact);
vi.mock("sonner", async () => (await import("@/test/convex")).sonner);
vi.mock("next/navigation", async () => ({
  ...(await import("@/test/convex")).nextNavigation,
  usePathname: () => "/agent",
}));
// The chat itself is tested with the chat panel; here only what the page asks of it.
vi.mock("./try-it-panel", () => ({
  TryItPanel: ({
    focus,
    published,
    hasDraft,
  }: {
    focus: TryFocus;
    published: number | null;
    hasDraft: boolean;
  }) => (
    <p data-testid="try-it">
      {focus.kind === "change" ? `change ${focus.skill}` : focus.kind}
      {` · version ${published ?? "none"} · ${hasDraft ? "draft" : "no draft"}`}
    </p>
  ),
}));
import { hosted, HOSTED_PROFILE, serve, setUpAgentPage } from "./agent-view.test-utils";

describe("the Agent page", () => {
  beforeEach(setUpAgentPage);
  afterEach(() => vi.unstubAllGlobals());

  describe("Knowledge", () => {
    test("lists the team's pages with who added them, and each client's", async () => {
      hosted();
      serve();
      renderInApp(<AgentView />);
      await openTab("Knowledge");
      const team = await screen.findByRole("list", { name: "Your team's pages" });
      expect(within(team).getByText("How we write titles")).toBeInTheDocument();
      expect(within(team).getByText(/Added by Jordan Lee/)).toBeInTheDocument();
      const clients = screen.getByRole("list", { name: "Clients' pages" });
      expect(within(clients).getByText("Harbour Bakery")).toBeInTheDocument();
      expect(within(clients).getByText("Brief, and 2 pages")).toBeInTheDocument();
    });

    test("adds a page", async () => {
      hosted();
      const fetched = serve();
      renderInApp(<AgentView />);
      const user = userEvent.setup();
      await openTab("Knowledge");
      await user.click(await screen.findByRole("button", { name: /Add Page/ }));
      await user.type(screen.getByLabelText("Page name"), "Music we use");
      await user.type(screen.getByLabelText("What it says"), "Only the licensed library.");
      await user.click(
        within(screen.getByRole("form", { name: "Add a page" })).getByRole("button", {
          name: "Add Page",
        }),
      );
      await waitFor(() =>
        expect(fetched).toHaveBeenCalledWith(
          "/api/agent-knowledge",
          expect.objectContaining({
            method: "POST",
            body: JSON.stringify({ name: "Music we use", body: "Only the licensed library." }),
          }),
        ),
      );
    });

    test("shows the business answers first, and an owner changes and saves them", async () => {
      hosted();
      serve();
      answerQuery(api.team.business.get, {
        about: "We bake sourdough.",
        answered: true,
        canEdit: true,
      });
      renderInApp(<AgentView />);
      const user = userEvent.setup();
      await openTab("Knowledge");
      const section = await screen.findByRole("region", { name: "About Your Business" });
      const about = within(section).getByRole("textbox", { name: "What do you do?" });
      expect(about).toHaveValue("We bake sourdough.");
      const save = within(section).getByRole("button", { name: "Save" });
      expect(save).toBeDisabled();
      await user.type(
        within(section).getByRole("textbox", { name: "Who is it for?" }),
        "Neighbours",
      );
      await user.click(save);
      await waitFor(() =>
        expect(mutationOf(api.team.business.save)).toHaveBeenCalledWith({
          organizationId: TEAM.id,
          about: "We bake sourdough.",
          audience: "Neighbours",
          promise: "",
          links: "",
        }),
      );
    });

    test("a member reads the business answers but cannot change them", async () => {
      hosted();
      serve();
      answerQuery(api.team.business.get, { about: "We bake.", answered: true, canEdit: false });
      renderInApp(<AgentView />);
      await openTab("Knowledge");
      const section = await screen.findByRole("region", { name: "About Your Business" });
      expect(within(section).getByText(/Only a team owner or admin/)).toBeInTheDocument();
      expect(within(section).queryByRole("button", { name: "Save" })).toBeNull();
      expect(within(section).getByRole("textbox", { name: "What do you do?" })).toHaveAttribute(
        "readonly",
      );
    });

    test("says so when the agent can't be reached", async () => {
      hosted();
      serve({ knowledge: null });
      renderInApp(<AgentView />);
      await openTab("Knowledge");
      expect(await screen.findByText(/its pages cannot be shown/)).toBeInTheDocument();
    });

    test("words a client's pages", () => {
      expect(clientLine({ pages: 0, hasBrief: true })).toBe("Brief");
      expect(clientLine({ pages: 1, hasBrief: false })).toBe("1 page");
      expect(clientLine({ pages: 0, hasBrief: false })).toBe("No pages yet");
    });
  });

  describe("Tools", () => {
    const SETTINGS = {
      build: "ask",
      try: "ask",
      switch: "ask",
      files: "ask",
      search: "allow",
      browser: "ask",
    };

    test("an owner sets a tool, and only the settings it can have are offered", async () => {
      const user = userEvent.setup();
      hosted();
      serve();
      answerQuery(api.agent.agentTools.get, { canEdit: true, settings: SETTINGS });
      const set = mutationOf(api.agent.agentTools.set);
      renderInApp(<AgentView />);
      await openTab("Tools");
      const automations = await screen.findByRole("list", { name: "Automations" });
      const build = within(automations).getByRole("combobox", {
        name: "Build And Change Automations",
      });
      expect(build).toHaveTextContent("Ask First");
      await user.click(build);
      await user.click(await screen.findByRole("option", { name: /Always Allow/ }));
      expect(set).toHaveBeenCalledWith({
        organizationId: TEAM.id,
        tool: "build",
        setting: "allow",
      });

      // Switching automations on always asks: Always Allow is not offered.
      await user.click(
        within(automations).getByRole("combobox", { name: "Switch Automations On Or Off" }),
      );
      expect(await screen.findByRole("option", { name: /Off/ })).toBeInTheDocument();
      expect(screen.queryByRole("option", { name: /Always Allow/ })).toBeNull();
    });

    test("a member sees each setting but cannot change it", async () => {
      hosted();
      serve();
      answerQuery(api.agent.agentTools.get, {
        canEdit: false,
        settings: { ...SETTINGS, search: "off" },
      });
      renderInApp(<AgentView />);
      await openTab("Tools");
      const web = await screen.findByRole("list", { name: "Other Tools" });
      const search = within(web).getByText("Search The Web").closest("li")!;
      expect(within(search).getByText("Off")).toBeInTheDocument();
      expect(screen.queryByRole("combobox")).toBeNull();
      expect(screen.getByText(/Owners and admins change these/)).toBeInTheDocument();
    });

    test("a hosted team sees only the tools it has, and none of the agent's own workings", async () => {
      hosted();
      serve();
      answerQuery(api.agent.agentTools.get, { canEdit: true, settings: SETTINGS });
      renderInApp(<AgentView />);
      await openTab("Tools");
      expect(await screen.findByText("Search The Web")).toBeInTheDocument();
      expect(screen.getAllByRole("combobox")).toHaveLength(5);
      for (const internal of [/Read Your Team/, /Helpers/, /Guide/, /Background/]) {
        expect(screen.queryByText(internal)).toBeNull();
      }
      expect(screen.queryByText("Use A Browser")).toBeNull();
      expect(screen.queryByText("Make Pictures")).toBeNull();
      expect(screen.queryByText("Not Set Up")).toBeNull();
      expect(document.body.textContent).not.toMatch(/[A-Z_]{6,}=|agent server/);
    });

    test("says so when the agent can't be reached, rather than listing nothing", async () => {
      hosted();
      serve({ profile: null });
      answerQuery(api.agent.agentTools.get, { canEdit: true, settings: SETTINGS });
      renderInApp(<AgentView />);
      await openTab("Tools");
      expect(await screen.findByText(/The agent could not be reached/)).toBeInTheDocument();
    });

    test("a self-hosted owner sees what is not set up, linked to the guide, and opens Studio", async () => {
      answerQuery(api.agent.agentStudio.access, {
        edition: "self-hosted",
        canOpen: true,
        address: "https://agent.example.test/studio",
      });
      answerQuery(api.agent.agentTools.get, { canEdit: true, settings: SETTINGS });
      serve({ profile: { ...HOSTED_PROFILE, studio: true } });
      renderInApp(<AgentView />);
      const open = await screen.findByRole("link", { name: /Open In Studio/ });
      expect(open).toHaveAttribute("href", `/api/agent-studio?team=${TEAM.id}`);
      expect(open).toHaveAttribute("target", "_blank");
      await openTab("Tools");
      const web = await screen.findByRole("list", { name: "Other Tools" });
      const browser = within(web).getByText("Use A Browser").closest("li")!;
      expect(within(browser).getByRole("link", { name: "Not Set Up" })).toHaveAttribute(
        "href",
        expect.stringContaining("self-hosting.md#agent-server"),
      );
      expect(within(browser).queryByRole("combobox")).toBeNull();
      expect(document.body.textContent).not.toMatch(/WORKSPACE_BROWSER|AGENT_STUDIO/);
    });

    test("a self-hosted member sees Not Set Up with no link", async () => {
      answerQuery(api.agent.agentStudio.access, {
        edition: "self-hosted",
        canOpen: false,
        address: null,
      });
      answerQuery(api.agent.agentTools.get, { canEdit: false, settings: SETTINGS });
      serve();
      renderInApp(<AgentView />);
      await openTab("Tools");
      const web = await screen.findByRole("list", { name: "Other Tools" });
      expect(within(web).getAllByText("Not Set Up").length).toBeGreaterThan(0);
      expect(screen.queryByRole("link", { name: "Not Set Up" })).toBeNull();
    });
  });
});
