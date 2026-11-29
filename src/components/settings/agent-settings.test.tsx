import { api } from "@convex/_generated/api";
import { AGENT_MODELS, MAX_HOUSE_RULES_CHARS, NO_AGENT_SETTINGS } from "@takewon/automation-core";
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { answerQuery, resetConvex } from "@/test/convex";
import { renderInApp } from "@/test/render";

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

describe("Settings → Agent", () => {
  beforeEach(() => {
    resetConvex();
    window.history.replaceState(null, "", "/settings/agent");
    answerQuery(api.teamSettings.get, SETTINGS);
  });
  afterEach(() => vi.unstubAllGlobals());

  test("a team sets the model here, and is told the server's own model", async () => {
    serveProfile(HOSTED_PROFILE);
    renderInApp(<AgentSettings />);
    const tabs = screen.getAllByRole("tab").map((tab) => tab.textContent);
    // Instructions, skills and what it can do live on the Agent page now.
    expect(tabs).toEqual(["Setup", "Your Anthropic Key"]);
    expect(
      await screen.findByText(
        "Default is Claude Sonnet 5.5, the model your agent server is set up with.",
      ),
    ).toBeInTheDocument();
  });
});
