import { api } from "@convex/_generated/api";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { answerQuery, mutationOf } from "@/test/convex";
import { openTab, renderInApp, TEAM } from "@/test/render";

import { AgentView } from "./agent-view";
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
import { AGENT, HOOKS, hosted, serve, setUpAgentPage } from "./agent-view.test-utils";

describe("the Agent page", () => {
  beforeEach(setUpAgentPage);
  afterEach(() => vi.unstubAllGlobals());

  test("shows the tabs, the unpublished draft and the Try It panel, with no Studio when hosted", async () => {
    hosted();
    serve();
    renderInApp(<AgentView />);
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Instructions",
      "Skills2",
      "Knowledge",
      "Tools",
    ]);
    expect(screen.getByRole("tab", { name: "Skills" })).toBeInTheDocument();
    expect(
      screen.getByText(/Version 2 in use since .* · Changes not published/),
    ).toBeInTheDocument();
    const bar = screen.getByRole("region", { name: "Unpublished changes" });
    expect(within(bar).getByRole("button", { name: "Publish" })).toBeEnabled();
    expect(within(bar).getByRole("button", { name: "Throw Away" })).toBeEnabled();
    expect(screen.getByTestId("try-it")).toHaveTextContent("try · version 2 · draft");
    expect(screen.queryByRole("link", { name: /Open In Studio/ })).toBeNull();
  });

  test("opens the chat from the header and from the Instructions line, not the settings", async () => {
    hosted();
    serve();
    const user = userEvent.setup();
    localStorage.removeItem("takewon-agent-open");
    renderInApp(<AgentView />);
    await user.click(screen.getByRole("button", { name: "Open Chat" }));
    expect(localStorage.getItem("takewon-agent-open")).toBe("1");
    localStorage.removeItem("takewon-agent-open");
    await user.click(await screen.findByRole("button", { name: "open the chat" }));
    expect(localStorage.getItem("takewon-agent-open")).toBe("1");
    localStorage.removeItem("takewon-agent-open");
  });

  test("points to the AI Apps page, where Claude, Codex and n8n connect", () => {
    hosted();
    serve();
    renderInApp(<AgentView />);
    expect(screen.getByRole("link", { name: "Connect AI Apps" }).getAttribute("href")).toBe(
      "/settings/integrations?tab=ai-apps",
    );
  });

  test("an owner publishes the draft with a note", async () => {
    hosted();
    serve();
    renderInApp(<AgentView />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await user.type(screen.getByLabelText("What changed"), "Hooks skill");
    await user.click(screen.getByRole("button", { name: "Publish Version 3" }));
    await waitFor(() =>
      expect(mutationOf(api.agent.teamAgent.publish)).toHaveBeenCalledWith({
        organizationId: TEAM.id,
        note: "Hooks skill",
      }),
    );
  });

  test("Throw Away asks first, and only the confirm throws the draft away", async () => {
    hosted();
    serve();
    renderInApp(<AgentView />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Throw Away" }));
    expect(screen.getByText(/Every change since version 2 goes/)).toBeInTheDocument();
    expect(mutationOf(api.agent.teamAgent.discardDraft)).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Throw Away Changes" }));
    await waitFor(() =>
      expect(mutationOf(api.agent.teamAgent.discardDraft)).toHaveBeenCalledWith({
        organizationId: TEAM.id,
      }),
    );
  });

  test("Versions opens beside the settings in place of Try It, and closes back to it", async () => {
    hosted();
    serve();
    renderInApp(<AgentView />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Versions" }));
    expect(await screen.findByRole("complementary", { name: "Versions" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("tab", { name: "Instructions" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Close Versions" }));
    expect(screen.getByRole("complementary", { name: "Try It" })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Versions" })).toBeNull();
  });

  test("a draft whose skill check is not done can't be published yet", () => {
    hosted();
    serve();
    answerQuery(api.agent.teamAgent.get, {
      ...AGENT,
      skills: [{ name: "hook-ideas", change: "new", checking: true }, AGENT.skills[1]],
    });
    renderInApp(<AgentView />);
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
    expect(screen.getByText("A skill is still being checked.")).toBeInTheDocument();
  });

  test("instructions go into the draft, not straight to the agent", async () => {
    hosted();
    serve();
    renderInApp(<AgentView />);
    const user = userEvent.setup();
    expect(screen.getByRole("textbox", { name: "Instructions" })).toHaveAttribute("readonly");
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const box = screen.getByRole("textbox", { name: "Instructions" });
    await user.clear(box);
    await user.type(box, "Never use all capitals.");
    await user.click(screen.getByRole("button", { name: "Save To Draft" }));
    await waitFor(() =>
      expect(mutationOf(api.agent.teamAgent.saveInstructions)).toHaveBeenCalledWith({
        organizationId: TEAM.id,
        instructions: "Never use all capitals.",
      }),
    );
    expect(mutationOf(api.agent.teamAgent.publish)).not.toHaveBeenCalled();
  });

  test("with no instructions yet, an owner starts from an example", async () => {
    hosted();
    serve();
    answerQuery(api.agent.teamAgent.get, {
      ...AGENT,
      content: { ...AGENT.content, instructions: "" },
    });
    renderInApp(<AgentView />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Clips no longer than 30 seconds/ }));
    expect(screen.getByRole("textbox", { name: "Instructions" })).toHaveValue(
      "Clips no longer than 30 seconds.",
    );
    expect(screen.queryByRole("list", { name: "Example instructions" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save To Draft" })).toBeInTheDocument();
  });

  test("a member reads it all but changes nothing", async () => {
    hosted();
    serve();
    answerQuery(api.agent.teamAgent.get, { ...AGENT, canEdit: false });
    renderInApp(<AgentView />);
    expect(screen.getByRole("textbox", { name: "Instructions" })).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
    await openTab("Skills");
    expect(await screen.findByRole("list", { name: "Your team's skills" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add From Library/ })).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Versions" }));
    await screen.findByRole("list", { name: "Versions" });
    expect(screen.queryByRole("button", { name: "Put Back" })).toBeNull();
  });

  describe("Studio", () => {
    test("with Studio off on the server, the page says nothing about it", async () => {
      answerQuery(api.agent.agentStudio.access, {
        edition: "self-hosted",
        canOpen: true,
        address: "https://agent.example.test/studio",
      });
      serve();
      renderInApp(<AgentView />);
      expect(await screen.findByRole("heading", { name: "Agent" })).toBeInTheDocument();
      expect(screen.queryByText(/Mastra Studio is off/)).toBeNull();
      expect(screen.queryByText(/AGENT_STUDIO/)).toBeNull();
      expect(screen.queryByRole("link", { name: /Open In Studio/ })).toBeNull();
    });

    test("says why Studio did not open when sent back", () => {
      window.history.replaceState(null, "", "/agent?studio=not-allowed");
      answerQuery(api.agent.agentStudio.access, {
        edition: "self-hosted",
        canOpen: false,
        address: null,
      });
      serve();
      renderInApp(<AgentView />);
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Only a team owner or admin on a self-hosted copy can open Studio.",
      );
      expect(screen.queryByText("AGENT_STUDIO=true")).toBeNull();
    });
  });

  describe("History", () => {
    test("an earlier version is put back into the draft, not published", async () => {
      hosted();
      serve();
      answerQuery(api.agent.teamAgent.version, ({ number }: Record<string, unknown>) => ({
        number,
        note: null,
        byName: "Jordan Lee",
        at: Date.UTC(2026, 10, 27),
        skills: 0,
        content:
          number === 1
            ? { instructions: "Clips of any length.", skills: [] }
            : { instructions: "Clips no longer than 45 seconds.", skills: [HOOKS] },
      }));
      renderInApp(<AgentView />);
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Versions" }));
      const versions = await screen.findByRole("list", { name: "Versions" });
      const [second, first] = within(versions).getAllByRole("listitem");
      expect(within(second).getByText("In use")).toBeInTheDocument();
      expect(within(second).queryByRole("button", { name: "Put Back" })).toBeNull();

      await user.click(within(first).getByRole("button", { name: "See What Changed" }));
      const changes = await screen.findByRole("list", { name: "What changed since version 1" });
      expect(within(changes).getByText("It does not have hook-ideas.")).toBeInTheDocument();

      await user.click(within(first).getByRole("button", { name: "Put Back" }));
      await waitFor(() =>
        expect(mutationOf(api.agent.teamAgent.restore)).toHaveBeenCalledWith({
          organizationId: TEAM.id,
          number: 1,
        }),
      );
      expect(mutationOf(api.agent.teamAgent.publish)).not.toHaveBeenCalled();
    });
  });
});
