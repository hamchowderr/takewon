import { api } from "@convex/_generated/api";
import { AGENT_MODELS, MAX_HOUSE_RULES_CHARS, NO_AGENT_SETTINGS } from "@takewon/automation-core";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { answerQuery, resetConvex } from "@/test/convex";
import { openTab, renderInApp } from "@/test/render";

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
  // As on the hosted edition: no key of the team's own, and no signing in with ChatGPT.
  anthropicKeyOffered: false,
  chatgptPlanOffered: false,
  chatgptPlan: null,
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
    // Instructions, skills and what it can do live on the Agent page now. On hosted nobody
    // enters a key, so there is no key tab, and a page of one tab shows no tab bar.
    expect(screen.queryAllByRole("tab")).toEqual([]);
    expect(screen.queryByLabelText("API Key")).toBeNull();
    expect(await screen.findByText("Default is Claude Sonnet 5.5.")).toBeInTheDocument();
  });

  test("a self-hosted copy signs in with ChatGPT, and the plan's models are picked under Setup", async () => {
    answerQuery(api.teamSettings.get, {
      ...SETTINGS,
      anthropicKeyOffered: true,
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
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Setup",
      "Your Anthropic Key",
      "Your ChatGPT Plan",
    ]);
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
});
