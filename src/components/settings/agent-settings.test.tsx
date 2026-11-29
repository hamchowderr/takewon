import { api } from "@convex/_generated/api";
import { AGENT_MODELS, MAX_HOUSE_RULES_CHARS, NO_AGENT_SETTINGS } from "@takewon/automation-core";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { answerQuery, resetConvex } from "@/test/convex";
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
  });
  afterEach(() => vi.unstubAllGlobals());

  test("a hosted team sets the model and rules, and is told the server's own model", async () => {
    answerQuery(api.agentStudio.access, { edition: "hosted", canOpen: false, address: null });
    serveProfile(HOSTED_PROFILE);
    renderInApp(<AgentSettings />);
    const tabs = screen.getAllByRole("tab").map((tab) => tab.textContent);
    // No Studio for a hosted customer.
    expect(tabs).toEqual(["Setup", "What It Can Do", "Your Anthropic Key"]);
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
    serveProfile(HOSTED_PROFILE);
    renderInApp(<AgentSettings />);
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(3));
    expect(screen.queryByRole("tab", { name: "Studio" })).toBeNull();
  });
});
