import { api } from "@convex/_generated/api";
import { AGENT_MODELS, MAX_HOUSE_RULES_CHARS, NO_AGENT_SETTINGS } from "@takewon/automation-core";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { answerQuery, mutationOf, resetConvex } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import type { AgentProfile } from "./agent-profile";
import { AgentSettings } from "./settings-view";

vi.mock("convex/react", async () => (await import("@/test/convex")).convexReact);
vi.mock("sonner", async () => (await import("@/test/convex")).sonner);
vi.mock("next/navigation", async () => ({
  ...(await import("@/test/convex")).nextNavigation,
  usePathname: () => "/settings/agent",
}));

const SETTINGS = {
  canEdit: true,
  agent: NO_AGENT_SETTINGS,
  agentModels: AGENT_MODELS.map(({ id, name, note }) => ({ id, name, note })),
  mostHouseRules: MAX_HOUSE_RULES_CHARS,
  anthropicKey: null,
  // As on the hosted edition: no signing in with ChatGPT.
  chatgptPlanOffered: false,
  chatgptPlan: null,
};

const TEAM_AGENT = {
  canEdit: true,
  published: 2,
  content: { instructions: "Clips no longer than 45 seconds.", skills: [] },
  hasDraft: false,
  draftAt: null,
  versions: [
    {
      number: 2,
      note: "Shorter clips",
      byName: "Jordan Lee",
      at: Date.UTC(2026, 10, 28),
      skills: 0,
    },
    { number: 1, note: null, byName: "Jordan Lee", at: Date.UTC(2026, 10, 27), skills: 0 },
  ],
};

// The hosted agent server: no sandbox, no browser.
const HOSTED_PROFILE: AgentProfile = {
  defaultModel: "anthropic/claude-sonnet-5-5",
  webSearch: true,
  browser: false,
  helpers: ["Writer", "Review"],
  pictures: false,
  knowledge: true,
  threads: true,
  sandbox: false,
  studio: false,
};

function serveProfile(profile: AgentProfile | null) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => (profile ? Response.json(profile) : new Response("down", { status: 502 }))),
  );
}

function openTab(name: string) {
  return userEvent.setup().click(screen.getByRole("tab", { name }));
}

describe("Settings → Agent", () => {
  beforeEach(() => {
    resetConvex();
    window.history.replaceState(null, "", "/settings/agent");
    answerQuery(api.teamSettings.get, SETTINGS);
    answerQuery(api.teamAgent.get, TEAM_AGENT);
  });
  afterEach(() => vi.unstubAllGlobals());

  test("a hosted team sets the model and rules, and is told the server's own model", async () => {
    answerQuery(api.agentStudio.access, { edition: "hosted", canOpen: false, address: null });
    serveProfile(HOSTED_PROFILE);
    renderInApp(<AgentSettings />);
    const tabs = screen.getAllByRole("tab").map((tab) => tab.textContent);
    // No Studio for a hosted customer.
    expect(tabs).toEqual([
      "Setup",
      "Instructions And Skills",
      "What It Can Do",
      "Your Anthropic Key",
    ]);
    expect(
      await screen.findByText(
        "Default is Claude Sonnet 5.5, the model your agent server is set up with.",
      ),
    ).toBeInTheDocument();
  });

  test("What It Can Do lists only what the server has, what it asks first and what it can't", async () => {
    answerQuery(api.agentStudio.access, { edition: "hosted", canOpen: false, address: null });
    serveProfile(HOSTED_PROFILE);
    renderInApp(<AgentSettings />);
    await openTab("What It Can Do");

    const can = await screen.findByRole("list", { name: "It can" });
    expect(within(can).getByText("Build And Change Automations")).toBeInTheDocument();
    expect(within(can).getByText("Search The Web")).toBeInTheDocument();
    expect(within(can).getByText(/Here: Writer, Review\./)).toBeInTheDocument();
    // Switched off on the hosted server, so never promised.
    expect(within(can).queryByText("Use A Browser")).toBeNull();
    expect(within(can).queryByText("Make Pictures")).toBeNull();
    // A hosted team doesn't run the server, so it isn't told how to switch things on.
    expect(screen.queryByRole("list", { name: "Off on your agent server" })).toBeNull();

    expect(
      within(screen.getByRole("list", { name: "It asks you first" })).getByText(
        "Making a new automation or changing one",
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "It can't" })).getByText(
        "Change your Settings, brand, members or billing",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Takewon")).toBeInTheDocument();
  });

  test("says so when the agent can't be reached, rather than listing nothing", async () => {
    answerQuery(api.agentStudio.access, { edition: "hosted", canOpen: false, address: null });
    serveProfile(null);
    renderInApp(<AgentSettings />);
    await openTab("What It Can Do");
    expect(await screen.findByText(/The agent could not be reached/)).toBeInTheDocument();
  });

  test("a self-hosted owner sees what is off and how to switch it on, and gets Studio", async () => {
    answerQuery(api.agentStudio.access, {
      edition: "self-hosted",
      canOpen: true,
      address: "https://agent.example.test/studio",
    });
    serveProfile({ ...HOSTED_PROFILE, studio: true });
    renderInApp(<AgentSettings />);
    await openTab("What It Can Do");
    const off = await screen.findByRole("list", { name: "Off on your agent server" });
    expect(within(off).getByText("Use A Browser")).toBeInTheDocument();
    expect(within(off).getByText("WORKSPACE_BROWSER=true")).toBeInTheDocument();
    expect(screen.getByText("Whoever Runs This Copy")).toBeInTheDocument();

    await openTab("Studio");
    const open = await screen.findByRole("link", { name: /Open Studio/ });
    expect(open).toHaveAttribute("href", `/api/agent-studio?team=${TEAM.id}`);
    expect(open).toHaveAttribute("target", "_blank");
    expect(screen.getByText(/applies to every team on this copy/)).toBeInTheDocument();
  });

  test("with Studio off on the server, the owner is told how to switch it on", async () => {
    answerQuery(api.agentStudio.access, {
      edition: "self-hosted",
      canOpen: true,
      address: "https://agent.example.test/studio",
    });
    serveProfile(HOSTED_PROFILE);
    renderInApp(<AgentSettings />);
    await openTab("Studio");
    expect(await screen.findByText("Studio is off on your agent server")).toBeInTheDocument();
    expect(screen.getByText("AGENT_STUDIO=true")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Open Studio/ })).toBeNull();
  });

  test("a member on a self-hosted copy gets no Studio tab", async () => {
    answerQuery(api.agentStudio.access, { edition: "self-hosted", canOpen: false, address: null });
    answerQuery(api.teamSettings.get, { ...SETTINGS, chatgptPlanOffered: true });
    serveProfile(HOSTED_PROFILE);
    renderInApp(<AgentSettings />);
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(5));
    expect(screen.queryByRole("tab", { name: "Studio" })).toBeNull();
  });

  test("a self-hosted copy signs in with ChatGPT, and the plan's models are picked under Setup", async () => {
    answerQuery(api.agentStudio.access, { edition: "self-hosted", canOpen: false, address: null });
    answerQuery(api.teamSettings.get, {
      ...SETTINGS,
      chatgptPlanOffered: true,
      chatgptPlan: {
        email: "jordan@example.com",
        setAt: Date.UTC(2026, 10, 29),
        models: [{ slug: "gpt-6.2-sol", name: "GPT-6.2" }],
      },
      agentModels: [
        ...SETTINGS.agentModels,
        {
          id: "chatgpt/gpt-6.2-sol",
          name: "GPT-6.2 (ChatGPT plan)",
          note: "Runs on your ChatGPT plan and counts toward its usage limits.",
        },
      ],
    });
    serveProfile(HOSTED_PROFILE);
    renderInApp(<AgentSettings />);
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toContain("Your ChatGPT Plan");
    await openTab("Your ChatGPT Plan");
    expect(await screen.findByText("Signed in as jordan@example.com")).toBeInTheDocument();

    await openTab("Setup");
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "Model" }));
    await user.click(await screen.findByRole("option", { name: "GPT-6.2 (ChatGPT plan)" }));
    expect(
      screen.getByText("Runs on your ChatGPT plan and counts toward its usage limits."),
    ).toBeInTheDocument();
  });

  describe("Instructions And Skills", () => {
    test("an owner adds a skill and publishes, with a note", async () => {
      answerQuery(api.agentStudio.access, { edition: "hosted", canOpen: false, address: null });
      serveProfile(HOSTED_PROFILE);
      renderInApp(<AgentSettings />);
      const user = userEvent.setup();
      await openTab("Instructions And Skills");
      expect(await screen.findByRole("status")).toHaveTextContent("The agent uses version 2.");
      expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();

      await user.click(screen.getByRole("button", { name: "Add Skill" }));
      await user.type(screen.getByLabelText("Name"), "Hook Ideas");
      await user.tab();
      expect(screen.getByLabelText("Name")).toHaveValue("hook-ideas");
      await user.type(screen.getByLabelText("When To Use"), "Use for hooks.");
      await user.type(screen.getByLabelText("What To Do"), "Three hooks.");
      await user.type(screen.getByLabelText("What changed"), "Hooks skill");
      await user.click(screen.getByRole("button", { name: "Publish" }));

      await waitFor(() =>
        expect(mutationOf(api.teamAgent.publish)).toHaveBeenCalledWith({
          organizationId: TEAM.id,
          note: "Hooks skill",
        }),
      );
      expect(mutationOf(api.teamAgent.saveDraft)).toHaveBeenCalledWith({
        organizationId: TEAM.id,
        content: {
          instructions: "Clips no longer than 45 seconds.",
          skills: [
            { name: "hook-ideas", description: "Use for hooks.", instructions: "Three hooks." },
          ],
        },
      });
    });

    test("an earlier version is put back into the draft, not published", async () => {
      answerQuery(api.agentStudio.access, { edition: "hosted", canOpen: false, address: null });
      serveProfile(HOSTED_PROFILE);
      renderInApp(<AgentSettings />);
      await openTab("Instructions And Skills");
      const versions = await screen.findByRole("list", { name: "Versions" });
      expect(within(versions).getByText("In use")).toBeInTheDocument();
      expect(within(versions).queryByRole("button", { name: "Put Back Version 2" })).toBeNull();
      await userEvent
        .setup()
        .click(within(versions).getByRole("button", { name: "Put Back Version 1" }));
      await waitFor(() =>
        expect(mutationOf(api.teamAgent.restore)).toHaveBeenCalledWith({
          organizationId: TEAM.id,
          number: 1,
        }),
      );
      expect(mutationOf(api.teamAgent.publish)).not.toHaveBeenCalled();
    });

    test("a member reads it but cannot change it", async () => {
      answerQuery(api.agentStudio.access, { edition: "hosted", canOpen: false, address: null });
      answerQuery(api.teamAgent.get, { ...TEAM_AGENT, canEdit: false });
      serveProfile(HOSTED_PROFILE);
      renderInApp(<AgentSettings />);
      await openTab("Instructions And Skills");
      expect(await screen.findByRole("textbox", { name: "Instructions" })).toBeDisabled();
      expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Add Skill" })).toBeNull();
      expect(screen.getByText("Only a team owner or admin can change this.")).toBeInTheDocument();
    });
  });
});
