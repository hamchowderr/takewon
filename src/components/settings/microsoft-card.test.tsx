import { api } from "@convex/_generated/api";
import { scopesFor } from "@convex/lib/microsoftScopes";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import { actionOf, answerQuery, mutationOf, toastError, toastSuccess } from "@/test/convex";
import { openTab, renderInApp, TEAM } from "@/test/render";

const linkSocial = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth-client", () => ({ authClient: { linkSocial } }));

import { MicrosoftCard } from "./microsoft-card";

const empty = { ready: true, me: null, others: [], imports: [], channels: [] };
const connected = {
  ready: true,
  me: {
    msName: "Jordan Lee",
    msEmail: "jordan@salthouse.test",
    connectedAt: Date.UTC(2026, 10, 18, 18),
    autoImport: true,
    needsReconnect: false,
    includeShared: false,
    sharedGranted: false,
    channelsGranted: false,
  },
  channels: [] as { _id: string; teamName: string; channelName: string; since: number }[],
  others: [{ msName: "Maya O", memberName: "Maya Ortiz" }],
  imports: [
    {
      _id: "i1",
      topic: "Weekly Sync",
      startTime: Date.UTC(2026, 10, 18, 17),
      status: "done",
      error: null,
    },
    {
      _id: "i2",
      topic: "Client Kickoff",
      startTime: Date.UTC(2026, 10, 17, 17),
      status: "failed",
      error: "Connect your toolkit first, so there is somewhere for recordings to go.",
    },
  ],
};

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("the Microsoft 365 card", () => {
  test("says when this dashboard has no Microsoft app yet, with nothing to press", () => {
    answerQuery(api.integrations.microsoft.forTeam, { ...empty, ready: false });
    renderInApp(<MicrosoftCard />);
    expect(screen.getByText(/not set up on this dashboard yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("connecting opens Microsoft", async () => {
    answerQuery(api.integrations.microsoft.forTeam, empty);
    linkSocial.mockResolvedValue({
      data: { url: "https://login.test/common/oauth2/v2.0/authorize?state=abc" },
      error: null,
    });
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      href: "http://localhost/settings/microsoft",
      assign,
    } as Location);
    renderInApp(<MicrosoftCard />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Connect Microsoft 365" }));
    expect(linkSocial).toHaveBeenCalledWith({
      provider: "microsoft",
      scopes: scopesFor({}),
      callbackURL: "/settings/integrations/microsoft?microsoft=linked",
      errorCallbackURL: "/settings/integrations/microsoft?microsoft=refused",
      disableRedirect: true,
    });
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        "https://login.test/common/oauth2/v2.0/authorize?state=abc",
      ),
    );
    vi.restoreAllMocks();
  });

  test("shows the account, who else is connected, and what came in", async () => {
    answerQuery(api.integrations.microsoft.forTeam, connected);
    const setAuto = mutationOf(api.integrations.microsoft.setAutoImport);
    const disconnect = mutationOf(api.integrations.microsoft.disconnect);
    renderInApp(<MicrosoftCard />);
    expect(screen.getByText("Jordan Lee")).toBeInTheDocument();
    expect(screen.getByText(/Maya Ortiz \(Maya O\)/)).toBeInTheDocument();
    // What came in sits with the past recordings, a tab away from the connection.
    await openTab("Past Recordings");
    expect(screen.getByRole("link", { name: "In the Library" })).toHaveAttribute(
      "href",
      "/library",
    );
    expect(screen.getByText("Did Not Come In")).toBeInTheDocument();
    expect(screen.getByText(/Connect your toolkit first/)).toBeInTheDocument();
    await openTab("Connection");

    const user = userEvent.setup();
    await user.click(screen.getByRole("switch", { name: /Bring In New Recordings/ }));
    expect(setAuto).toHaveBeenCalledWith({ organizationId: TEAM.id, autoImport: false });
    await user.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(disconnect).toHaveBeenCalledWith({ organizationId: TEAM.id });
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Your Microsoft account is disconnected"),
    );
  });

  test("lists past recordings and brings one in", async () => {
    answerQuery(api.integrations.microsoft.forTeam, connected);
    const list = actionOf(api.integrations.microsoft.pastRecordings);
    list.mockResolvedValue([
      {
        itemId: "m1",
        topic: "Podcast Taping",
        startTime: Date.UTC(2026, 10, 16, 17),
        minutes: 58,
        size: 2_000_000_000,
        shared: false,
        brought: false,
      },
      {
        itemId: "m2",
        topic: "Weekly Sync",
        startTime: Date.UTC(2026, 10, 18, 17),
        minutes: 42,
        size: 100,
        shared: false,
        brought: true,
      },
    ]);
    const bring = actionOf(api.integrations.microsoft.bringIn);
    bring.mockResolvedValue("started");
    renderInApp(<MicrosoftCard />);
    const user = userEvent.setup();
    await openTab("Past Recordings");
    await user.click(screen.getByRole("button", { name: "Show the Last 30 Days" }));
    expect(await screen.findByText("Podcast Taping")).toBeInTheDocument();
    expect(screen.getByText(/58 min · 1\.9 GB/)).toBeInTheDocument();
    expect(screen.getByText("Brought in")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Bring in" }));
    expect(bring).toHaveBeenCalledWith({ organizationId: TEAM.id, itemId: "m1" });
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Podcast Taping is on its way to the Library"),
    );
    expect(screen.getAllByText("Brought in")).toHaveLength(2);
  });

  test("coming back from Microsoft says how it went, then tidies the address", async () => {
    window.history.replaceState(null, "", "/settings/microsoft?microsoft=taken");
    answerQuery(api.integrations.microsoft.forTeam, empty);
    renderInApp(<MicrosoftCard />);
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "That Microsoft account is already connected to another team.",
      ),
    );
    expect(window.location.search).toBe("");
  });

  test("a sign-in Microsoft stopped accepting offers to connect again", async () => {
    answerQuery(api.integrations.microsoft.forTeam, {
      ...connected,
      me: { ...connected.me, needsReconnect: true },
    });
    linkSocial.mockResolvedValue({ data: { url: "https://login.test/again" }, error: null });
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      href: "http://localhost/settings/microsoft",
      assign,
    } as Location);
    renderInApp(<MicrosoftCard />);
    expect(screen.getByText(/stopped accepting your sign-in/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Connect Again" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://login.test/again"));
    vi.restoreAllMocks();
  });

  test("meetings shared with me: the first time asks Microsoft, after that it is a switch", async () => {
    answerQuery(api.integrations.microsoft.forTeam, connected);
    linkSocial.mockResolvedValue({ data: { url: "https://login.test/shared" }, error: null });
    const setShared = mutationOf(api.integrations.microsoft.setIncludeShared);
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      href: "http://localhost/settings/microsoft",
      assign,
    } as Location);
    const { unmount } = renderInApp(<MicrosoftCard />);
    const user = userEvent.setup();
    const shared = screen.getByRole("switch", { name: /Also bring in meetings shared with me/ });
    expect(shared).not.toBeChecked();
    expect(screen.getByText(/other people's Teams meetings you were in/)).toBeInTheDocument();
    await user.click(shared);
    expect(linkSocial).toHaveBeenCalledWith({
      provider: "microsoft",
      scopes: scopesFor({ shared: true }),
      callbackURL: "/settings/integrations/microsoft?microsoft=linked",
      errorCallbackURL: "/settings/integrations/microsoft?microsoft=refused",
      disableRedirect: true,
    });
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://login.test/shared"));
    expect(setShared).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    unmount();

    // Allowed already: switching it off and on needs no sign-in.
    answerQuery(api.integrations.microsoft.forTeam, {
      ...connected,
      me: { ...connected.me, includeShared: true, sharedGranted: true },
    });
    renderInApp(<MicrosoftCard />);
    const on = screen.getByRole("switch", { name: /Also bring in meetings shared with me/ });
    expect(on).toBeChecked();
    await user.click(on);
    expect(setShared).toHaveBeenCalledWith({ organizationId: TEAM.id, includeShared: false });
  });

  test("a shared recording is marked as shared, and brought in from its own OneDrive", async () => {
    answerQuery(api.integrations.microsoft.forTeam, {
      ...connected,
      me: { ...connected.me, includeShared: true, sharedGranted: true },
    });
    actionOf(api.integrations.microsoft.pastRecordings).mockResolvedValue([
      {
        itemId: "s1",
        driveId: "drive-ana",
        shared: true,
        topic: "Board Review",
        startTime: Date.UTC(2026, 10, 17, 16),
        minutes: 30,
        size: 3_000_000,
        brought: false,
      },
    ]);
    const bring = actionOf(api.integrations.microsoft.bringIn);
    bring.mockResolvedValue("started");
    renderInApp(<MicrosoftCard />);
    const user = userEvent.setup();
    await openTab("Past Recordings");
    await user.click(screen.getByRole("button", { name: "Show the Last 30 Days" }));
    expect(await screen.findByText(/Shared with you/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Bring in" }));
    expect(bring).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      itemId: "s1",
      driveId: "drive-ana",
    });
  });

  test("coming back after allowing shared files says so", async () => {
    window.history.replaceState(null, "", "/settings/microsoft?microsoft=shared");
    answerQuery(api.integrations.microsoft.forTeam, empty);
    renderInApp(<MicrosoftCard />);
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Meetings shared with you now come in too"),
    );
  });

  test("channel meetings: the first time asks Microsoft to read your teams", async () => {
    answerQuery(api.integrations.microsoft.forTeam, connected);
    actionOf(api.integrations.microsoft.pastRecordings).mockResolvedValue([]);
    linkSocial.mockResolvedValue({
      data: { url: "https://login.test/authorize?state=abc" },
      error: null,
    });
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      assign,
    } as Location);
    renderInApp(<MicrosoftCard />);
    const section = screen.getByRole("region", { name: "Channel Meetings" });
    expect(section).toHaveTextContent(/saved to the channel's files/);
    await userEvent.setup().click(screen.getByRole("button", { name: "Choose Channels" }));
    expect(linkSocial).toHaveBeenCalledWith({
      provider: "microsoft",
      scopes: scopesFor({ channels: true }),
      callbackURL: "/settings/integrations/microsoft?microsoft=linked",
      errorCallbackURL: "/settings/integrations/microsoft?microsoft=refused",
      disableRedirect: true,
    });
    await waitFor(() => expect(assign).toHaveBeenCalled());
    vi.restoreAllMocks();
  });

  test("picking a channel brings its meetings in; a picked one can be stopped", async () => {
    answerQuery(api.integrations.microsoft.forTeam, {
      ...connected,
      me: { ...connected.me, channelsGranted: true },
      channels: [
        {
          _id: "c1",
          teamName: "Video team",
          channelName: "General",
          since: Date.UTC(2026, 10, 19),
        },
      ],
    });
    actionOf(api.integrations.microsoft.pastRecordings).mockResolvedValue([]);
    actionOf(api.integrations.microsoft.teamChannels).mockResolvedValue([
      {
        teamId: "team-video",
        teamName: "Video team",
        channels: [
          { id: "19:general", name: "General" },
          { id: "19:edits", name: "Edits" },
        ],
      },
    ]);
    const watch = actionOf(api.integrations.microsoft.watchChannel);
    watch.mockResolvedValue({ ok: true });
    const stop = mutationOf(api.integrations.microsoft.unwatchChannel);
    stop.mockResolvedValue(null);
    renderInApp(<MicrosoftCard />);
    expect(screen.getByText("Video team › General")).toBeInTheDocument();
    const select = screen.getByRole("combobox", { name: "Add a Channel" });
    await waitFor(() => expect(select).toBeEnabled());
    const user = userEvent.setup();
    await user.click(select);
    // A channel already picked is not offered again.
    expect(screen.queryByRole("option", { name: "Video team › General" })).toBeNull();
    await user.click(screen.getByRole("option", { name: "Video team › Edits" }));
    expect(watch).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      teamId: "team-video",
      teamName: "Video team",
      channelId: "19:edits",
      channelName: "Edits",
    });
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Recordings from Edits now come in"),
    );
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(stop).toHaveBeenCalledWith({ organizationId: TEAM.id, channelRowId: "c1" });
  });

  test("coming back linked puts the account on the team and says how it went", async () => {
    window.history.replaceState(null, "", "/settings/integrations/microsoft?microsoft=linked");
    answerQuery(api.integrations.microsoft.forTeam, empty);
    const attach = actionOf(api.integrations.microsoft.attach);
    attach.mockResolvedValue("missing_access");
    renderInApp(<MicrosoftCard />);
    await waitFor(() => expect(attach).toHaveBeenCalledWith({ organizationId: TEAM.id }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Microsoft 365 needs reading your files allowed on Microsoft's page. Try again.",
      ),
    );
  });

  test("a sign-in again keeps asking for what was allowed before", async () => {
    answerQuery(api.integrations.microsoft.forTeam, {
      ...connected,
      me: { ...connected.me, needsReconnect: true, sharedGranted: true, channelsGranted: true },
    });
    linkSocial.mockResolvedValue({ data: { url: "https://login.test/again" }, error: null });
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      assign: vi.fn(),
    } as Location);
    renderInApp(<MicrosoftCard />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Connect Again" }));
    expect(linkSocial).toHaveBeenCalledWith(
      expect.objectContaining({ scopes: scopesFor({ shared: true, channels: true }) }),
    );
    vi.restoreAllMocks();
  });

  test("coming back after allowing channels says to pick them", () => {
    window.history.replaceState(null, "", "/settings/microsoft?microsoft=channels");
    answerQuery(api.integrations.microsoft.forTeam, empty);
    renderInApp(<MicrosoftCard />);
    expect(toastSuccess).toHaveBeenCalledWith("Now pick the channels to bring in");
  });
});
