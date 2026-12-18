import { api } from "@convex/_generated/api";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { actionOf, answerQuery, toastError, toastSuccess } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { SETTINGS_PAGES, settingsLocation } from "./settings-pages";
import { ToolkitCard } from "./toolkit-card";

const base = {
  _id: "c1",
  apiKeyHint: "",
  status: "ok",
  buildNumber: "219",
  bucket: "takewon",
  lastCheckedAt: 1,
  lastError: null,
};
const ours = { ...base, ours: true, baseUrl: "https://media.example" };
const own = {
  ...base,
  ours: false,
  baseUrl: "https://toolkit.studio.example",
  apiKeyHint: "9f2a",
  bucket: "studio-media",
};

beforeEach(() => {
  answerQuery(api.integrations.toolkitConnections.list, [ours]);
  answerQuery(api.integrations.toolkitConnections.offersOurs, true);
  answerQuery(api.team.teamSettings.get, {
    canEdit: true,
    maxParallelJobs: 2,
    mostAllowed: 20,
    stepRetries: 3,
    mostRetries: 10,
    aiLimit: null,
    aiLimitRange: { min: 0.05, max: 100 },
    clearInBetweenDays: null,
    clearInBetweenRange: { min: 1, max: 365, usual: 30 },
    brand: null,
    music: null,
  });
  answerQuery(api.team.operator.me, false);
});

describe("Settings, Toolkit", () => {
  test("is a settings page with a Title Case name", () => {
    expect(SETTINGS_PAGES.find((page) => page.slug === "toolkit")?.title).toBe("Toolkit");
    expect(settingsLocation("/settings/toolkit")?.menu).toBe("toolkit");
  });

  test("on ours, there is nothing to set up and no address or key is shown", () => {
    renderInApp(<ToolkitCard />);
    expect(screen.getByText("Ours, Run for You")).toBeInTheDocument();
    expect(screen.getByText("Working")).toBeInTheDocument();
    expect(screen.queryByText(/media\.example/)).toBeNull();
    expect(screen.queryByLabelText("Toolkit address")).toBeNull();
  });

  // The platform owner's team is on the toolkit they lend everyone: they see that
  // toolkit's details in the same status card, and no offer to move to another.
  test("whoever runs this copy sees the toolkit they run, and is not offered another", () => {
    answerQuery(api.team.operator.me, true);
    renderInApp(<ToolkitCard />);
    const run = screen.getByTestId("toolkit-you-run");
    expect(within(run).getByText("Ours, Run for You")).toBeInTheDocument();
    expect(within(run).getByText("https://media.example")).toBeInTheDocument();
    expect(within(run).getByText("219")).toBeInTheDocument();
    expect(within(run).getByText("The takewon bucket")).toBeInTheDocument();
    expect(within(run).getByRole("button", { name: "Check Again" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "See its load and jobs" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Use Your Own Toolkit" })).toBeNull();
    expect(screen.queryByText(/Your Own Toolkit/)).toBeNull();
  });

  test("a customer on ours sees none of that", () => {
    renderInApp(<ToolkitCard />);
    expect(screen.queryByTestId("toolkit-you-run")).toBeNull();
    expect(screen.queryByText("The takewon bucket")).toBeNull();
    expect(screen.queryByRole("button", { name: "Check Again" })).toBeNull();
  });

  test("runs settings show to whoever runs the toolkit, not to a customer on ours", () => {
    const { unmount } = renderInApp(<ToolkitCard />);
    expect(screen.queryByTestId("runs-settings")).toBeNull();
    unmount();
    answerQuery(api.team.operator.me, true);
    renderInApp(<ToolkitCard />);
    expect(screen.getByTestId("runs-settings")).toBeInTheDocument();
  });

  test("on its own toolkit, the team sets its own runs", () => {
    answerQuery(api.integrations.toolkitConnections.list, [own]);
    renderInApp(<ToolkitCard />);
    expect(screen.getByTestId("runs-settings")).toBeInTheDocument();
  });

  test("Use your own toolkit opens the steps, with the fork, then tests and switches", async () => {
    const connect = actionOf(api.integrations.toolkitConnections.connect);
    connect.mockResolvedValue({ ok: true, buildNumber: "220" });
    const user = userEvent.setup();
    renderInApp(<ToolkitCard />);
    await user.click(screen.getByRole("button", { name: "Use Your Own Toolkit" }));
    const section = screen.getByTestId("own-toolkit");
    expect(
      within(section)
        .getByRole("link", { name: /github\.com\/hamchowderr\/no-code-architects-toolkit/ })
        .getAttribute("href"),
    ).toBe("https://github.com/hamchowderr/no-code-architects-toolkit");
    expect(within(section).getByText(/Give it storage/)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Toolkit address"), "https://toolkit.studio.example");
    await user.type(screen.getByLabelText("API key"), "secret");
    await user.click(screen.getByRole("button", { name: "Test and connect" }));
    expect(connect).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      baseUrl: "https://toolkit.studio.example",
      apiKey: "secret",
    });
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("You're on your own toolkit now."),
    );
    expect(screen.queryByLabelText("Toolkit address")).toBeNull();
  });

  test("hands over a prompt for any AI agent, with this dashboard's address, and our setup", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    renderInApp(<ToolkitCard />);
    await user.click(screen.getByRole("button", { name: "Use Your Own Toolkit" }));
    const prompt = screen.getByTestId("agent-prompt");
    await user.click(within(prompt).getByRole("button", { name: "Copy Prompt" }));
    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = writeText.mock.calls[0]![0];
    expect(copied).toContain(`takewon dashboard at ${window.location.origin}`);
    expect(copied).toContain(`CORS on that bucket for ${window.location.origin}`);
    // The prompt can be read before it is copied.
    expect(within(prompt).getByText("Prompt for your AI agent")).toBeInTheDocument();
    expect(
      within(prompt).getByText(/Ask me before you delete or stop anything/),
    ).toBeInTheDocument();
    // Or opened straight in any AI app, each with its own logo, carrying the prompt.
    await user.click(within(prompt).getByRole("button", { name: /Open in/ }));
    const chatgpt = await screen.findByRole("menuitem", { name: "ChatGPT" });
    expect(new URL(chatgpt.getAttribute("href")!).searchParams.get("q")).toBe(copied);
    expect(screen.getAllByRole("menuitem")).toHaveLength(5);
    await user.keyboard("{Escape}");
    // The providers' own connectors, so the agent does the work.
    const connectors = screen.getByTestId("agent-connectors");
    expect(within(connectors).getByText("https://mcp.cloudflare.com/mcp")).toBeInTheDocument();
    expect(within(connectors).getByText("https://<your Coolify address>/mcp")).toBeInTheDocument();
    expect(within(connectors).getByText("https://mcp.hostinger.com")).toBeInTheDocument();
    // And the setup ours runs on, named.
    const section = screen.getByTestId("own-toolkit");
    expect(within(section).getByText("Recommended Setup")).toBeInTheDocument();
    expect(within(section).getByText("Cloudflare R2 for files")).toBeInTheDocument();
    expect(within(section).getByText("Or Do It Yourself")).toBeInTheDocument();
  });

  test("says to copy the prompt by hand when the browser refuses", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    renderInApp(<ToolkitCard />);
    await user.click(screen.getByRole("button", { name: "Use Your Own Toolkit" }));
    await user.click(screen.getByRole("button", { name: "Copy Prompt" }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Copy the prompt by hand: the browser did not allow it.",
      ),
    );
  });

  test("can be closed again without changing anything", async () => {
    const user = userEvent.setup();
    renderInApp(<ToolkitCard />);
    await user.click(screen.getByRole("button", { name: "Use Your Own Toolkit" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Toolkit address")).toBeNull();
  });

  test("says why it can't switch while jobs are still running", async () => {
    actionOf(api.integrations.toolkitConnections.connect).mockResolvedValue({
      ok: false,
      reason: "busy",
      detail: "2 jobs are still out on your current toolkit. Switch once they finish.",
    });
    const user = userEvent.setup();
    renderInApp(<ToolkitCard />);
    await user.click(screen.getByRole("button", { name: "Use Your Own Toolkit" }));
    await user.type(screen.getByLabelText("Toolkit address"), "https://toolkit.studio.example");
    await user.type(screen.getByLabelText("API key"), "secret");
    await user.click(screen.getByRole("button", { name: "Test and connect" }));
    expect(await screen.findByText("Jobs are still running")).toBeInTheDocument();
    expect(screen.getByText(/2 jobs are still out/)).toBeInTheDocument();
  });

  test("on its own toolkit, shows it, checks it, and can go back to ours", async () => {
    answerQuery(api.integrations.toolkitConnections.list, [own]);
    const recheck = actionOf(api.integrations.toolkitConnections.recheck);
    recheck.mockResolvedValue({ ok: true, buildNumber: "220" });
    const useOurs = actionOf(api.integrations.toolkitConnections.connectOurs);
    useOurs.mockResolvedValue({ ok: true, buildNumber: "219" });
    const user = userEvent.setup();
    renderInApp(<ToolkitCard />);
    expect(screen.getByText("Your Own Toolkit")).toBeInTheDocument();
    expect(screen.getByText("https://toolkit.studio.example")).toBeInTheDocument();
    expect(screen.getByText("Ends 9f2a")).toBeInTheDocument();
    expect(screen.getByText("The studio-media bucket")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Use A Different Toolkit" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Check Again" }));
    expect(recheck).toHaveBeenCalledWith({ connectionId: "c1" });
    await user.click(screen.getByRole("button", { name: "Use Ours" }));
    expect(useOurs).toHaveBeenCalledWith({ organizationId: TEAM.id });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("You're on our toolkit."));
  });

  test("going back to ours says so when it does not answer", async () => {
    answerQuery(api.integrations.toolkitConnections.list, [own]);
    actionOf(api.integrations.toolkitConnections.connectOurs).mockResolvedValue({
      ok: false,
      reason: "unreachable",
      detail: "",
    });
    const user = userEvent.setup();
    renderInApp(<ToolkitCard />);
    await user.click(screen.getByRole("button", { name: "Use Ours" }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/did not answer/)),
    );
  });

  test("on a copy that lends none, the steps and form are open from the start", () => {
    answerQuery(api.integrations.toolkitConnections.list, []);
    answerQuery(api.integrations.toolkitConnections.offersOurs, false);
    renderInApp(<ToolkitCard />);
    expect(screen.getByText("No Toolkit Yet")).toBeInTheDocument();
    expect(screen.getByLabelText("Toolkit address")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  test("people who can't change settings see what is in use, nothing more", () => {
    answerQuery(api.team.teamSettings.get, {
      canEdit: false,
      maxParallelJobs: 2,
      mostAllowed: 20,
      stepRetries: 3,
      mostRetries: 10,
      aiLimit: null,
      aiLimitRange: { min: 0.05, max: 100 },
      clearInBetweenDays: null,
      clearInBetweenRange: { min: 1, max: 365, usual: 30 },
      brand: null,
      music: null,
    });
    renderInApp(<ToolkitCard />);
    expect(screen.getByText("Ours, Run for You")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Use Your Own Toolkit" })).toBeNull();
  });
});
