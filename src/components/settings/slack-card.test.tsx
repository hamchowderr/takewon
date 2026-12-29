import { api } from "@convex/_generated/api";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { actionOf, answerQuery, mutationOf, toastError, toastSuccess } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { SlackCard } from "./slack-card";

const connected = {
  connected: true,
  canEdit: true,
  slackTeamName: "Salt House",
  connectedAt: Date.UTC(2026, 10, 17, 18),
  connectedBy: "Jordan Lee",
  alertChannel: null,
  myLink: null,
};

const channels = [
  { id: "G0CLIENT", name: "client-x", private: true },
  { id: "C0VIDEO", name: "video-team", private: false },
];

describe("the Slack card", () => {
  test("walks an owner through making the app, with the manifest filled in", () => {
    answerQuery(api.integrations.slack.forTeam, { connected: false, canEdit: true });
    renderInApp(<SlackCard />);
    const create = screen.getByRole("link", { name: "Create the Slack app" });
    const manifest = JSON.parse(
      new URL(create.getAttribute("href") ?? "").searchParams.get("manifest_json") ?? "",
    );
    expect(manifest.display_information.name).toBe("takewon");
    expect(manifest.settings.event_subscriptions.request_url).toMatch(/\/api\/slack\/events$/);
    expect(screen.getByLabelText("Bot User OAuth Token")).toHaveAttribute("type", "password");
    expect(screen.getByLabelText("Signing Secret")).toHaveAttribute("type", "password");
    // Tests run at localhost, which Slack cannot reach.
    expect(screen.getByText("Slack can't reach this address")).toBeInTheDocument();
  });

  test("connects with the two pasted values, and shows what Slack said when it is refused", async () => {
    answerQuery(api.integrations.slack.forTeam, { connected: false, canEdit: true });
    const connect = actionOf(api.integrations.slack.connect);
    connect.mockResolvedValueOnce({ ok: false, detail: "That is not a bot token." });
    connect.mockResolvedValueOnce({ ok: true });
    renderInApp(<SlackCard />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Bot User OAuth Token"), "xoxp-user");
    await user.type(screen.getByLabelText("Signing Secret"), "secret");
    await user.click(screen.getByRole("button", { name: "Connect Slack" }));
    expect(await screen.findByText("That is not a bot token.")).toBeInTheDocument();
    expect(connect).toHaveBeenLastCalledWith({
      organizationId: TEAM.id,
      botToken: "xoxp-user",
      signingSecret: "secret",
    });

    await user.clear(screen.getByLabelText("Bot User OAuth Token"));
    await user.type(screen.getByLabelText("Bot User OAuth Token"), "xoxb-good");
    await user.click(screen.getByRole("button", { name: "Connect Slack" }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Slack is connected"));
  });

  test("an owner picks the Slack channel review activity goes to", async () => {
    answerQuery(api.integrations.slack.forTeam, connected);
    actionOf(api.integrations.slackReview.channels).mockResolvedValue(channels);
    const pick = actionOf(api.integrations.slackReview.setAlertChannel);
    pick.mockResolvedValue({ ok: true });
    renderInApp(<SlackCard />);
    const select = screen.getByRole("combobox", { name: "Review activity" });
    await waitFor(() => expect(select).toBeEnabled());
    expect(select).toHaveTextContent("Not posted");
    const user = userEvent.setup();
    await user.click(select);
    expect(screen.getByRole("option", { name: /Private\s*client-x/ })).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "#video-team" }));
    expect(pick).toHaveBeenCalledWith({ organizationId: TEAM.id, channelId: "C0VIDEO" });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Review activity goes to Slack"));
  });

  test("says why a channel was not picked", async () => {
    answerQuery(api.integrations.slack.forTeam, {
      ...connected,
      alertChannel: { id: "C0VIDEO", name: "video-team" },
    });
    actionOf(api.integrations.slackReview.channels).mockResolvedValue(channels);
    actionOf(api.integrations.slackReview.setAlertChannel).mockResolvedValue({
      ok: false,
      detail: "The app could not join #general.",
    });
    renderInApp(<SlackCard />);
    const select = screen.getByRole("combobox", { name: "Review activity" });
    await waitFor(() => expect(select).toBeEnabled());
    expect(select).toHaveTextContent("video-team");
    const user = userEvent.setup();
    await user.click(select);
    await user.click(screen.getByRole("option", { name: "Not posted" }));
    expect(await screen.findByText("The app could not join #general.")).toBeInTheDocument();
  });

  test("shows the connected workspace, and an owner can disconnect it", async () => {
    answerQuery(api.integrations.slack.forTeam, connected);
    actionOf(api.integrations.slackReview.channels).mockResolvedValue(channels);
    const disconnect = mutationOf(api.integrations.slack.disconnect);
    renderInApp(<SlackCard />);
    expect(screen.getByText("Salt House")).toBeInTheDocument();
    expect(screen.getByText(/by Jordan Lee/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Bot User OAuth Token")).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Disconnect" }));
    expect(disconnect).toHaveBeenCalledWith({ organizationId: TEAM.id });
  });

  test("someone under another Slack email gets a code to send the app, and can unlink later", async () => {
    answerQuery(api.integrations.slack.forTeam, { ...connected, canEdit: false });
    actionOf(api.integrations.slackReview.channels).mockResolvedValue(channels);
    const start = mutationOf(api.integrations.slack.startLink);
    start.mockResolvedValue({ code: "A1B2C3D4E5", expiresAt: Date.now() + 900_000 });
    const { unmount } = renderInApp(<SlackCard />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Link My Slack" }));
    expect(start).toHaveBeenCalledWith({ organizationId: TEAM.id });
    expect(await screen.findByText("link A1B2C3D4E5")).toBeInTheDocument();
    unmount();

    answerQuery(api.integrations.slack.forTeam, {
      ...connected,
      myLink: { linkedAt: Date.UTC(2026, 10, 28) },
    });
    const unlink = mutationOf(api.integrations.slack.unlinkMe);
    renderInApp(<SlackCard />);
    expect(screen.getByText(/Linked by Hand/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Unlink" }));
    expect(unlink).toHaveBeenCalledWith({ organizationId: TEAM.id });
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Your Slack account is unlinked"),
    );
  });

  test("a member sees whether it is connected, and nothing to change", () => {
    answerQuery(api.integrations.slack.forTeam, { connected: false, canEdit: false });
    const { unmount } = renderInApp(<SlackCard />);
    expect(screen.getByText(/A team owner or admin can connect it here/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create the Slack app" })).not.toBeInTheDocument();
    unmount();

    answerQuery(api.integrations.slack.forTeam, {
      ...connected,
      canEdit: false,
      alertChannel: { id: "C0VIDEO", name: "video-team" },
    });
    renderInApp(<SlackCard />);
    expect(screen.getByText("Salt House")).toBeInTheDocument();
    expect(screen.getByText(/posted to #video-team/)).toBeInTheDocument();
    expect(screen.getByText(/Approvals can be decided here too/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Notifications" })).toHaveAttribute(
      "href",
      "/settings/notifications",
    );
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Disconnect" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change" })).not.toBeInTheDocument();
  });

  test("with the dashboard's own Slack app, an owner adds it in one click and pastes nothing", async () => {
    answerQuery(api.integrations.slack.forTeam, {
      connected: false,
      canEdit: true,
      oneClick: true,
    });
    const start = mutationOf(api.integrations.slackOAuth.start);
    start.mockResolvedValue("https://slack.com/oauth/v2/authorize?client_id=1");
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign, href: window.location.href });
    renderInApp(<SlackCard />);
    expect(screen.getByText(/paid Slack workspaces, not Slack's free plan/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Bot User OAuth Token")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Signing Secret")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create the Slack app" })).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Add to Slack" }));
    expect(start).toHaveBeenCalledWith({ organizationId: TEAM.id, kind: "install" });
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith("https://slack.com/oauth/v2/authorize?client_id=1"),
    );
    vi.unstubAllGlobals();
  });

  test("with the dashboard's own Slack app, a teammate connects their Slack with Slack's sign-in", async () => {
    answerQuery(api.integrations.slack.forTeam, { ...connected, oneClick: true });
    actionOf(api.integrations.slackReview.channels).mockResolvedValue(channels);
    const start = mutationOf(api.integrations.slackOAuth.start);
    start.mockResolvedValue("https://slack.com/openid/connect/authorize?team=T0SALT");
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign, href: window.location.href });
    renderInApp(<SlackCard />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Connect My Slack" }));
    expect(start).toHaveBeenCalledWith({ organizationId: TEAM.id, kind: "person" });
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith("https://slack.com/openid/connect/authorize?team=T0SALT"),
    );
    expect(mutationOf(api.integrations.slack.startLink)).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  test("says so when Slack sends back a workspace on its free plan", async () => {
    answerQuery(api.integrations.slack.forTeam, {
      connected: false,
      canEdit: true,
      oneClick: true,
    });
    window.history.replaceState(null, "", "/settings/integrations/slack?slack=free_plan");
    renderInApp(<SlackCard />);
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "takewon works with paid Slack workspaces only. Your workspace is on Slack's free plan.",
      ),
    );
    expect(window.location.search).toBe("");
  });
});
