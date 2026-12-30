import { api } from "@convex/_generated/api";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import { actionOf, answerQuery, mutationOf, toastError, toastSuccess } from "@/test/convex";
import { openTab, renderInApp, TEAM } from "@/test/render";

import { ZoomCard } from "./zoom-card";

const empty = {
  ready: true,
  accountReady: false,
  wholeAccount: null,
  canManage: true,
  me: null,
  others: [],
  imports: [],
};
const connected = {
  ready: true,
  accountReady: false,
  wholeAccount: null,
  canManage: true,
  me: {
    zoomName: "Jordan Lee",
    zoomEmail: "jordan@salthouse.test",
    connectedAt: Date.UTC(2026, 10, 18, 18),
    autoImport: true,
  },
  others: [{ zoomName: "Maya O", memberName: "Maya Ortiz" }],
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
  vi.unstubAllGlobals();
});

/** The dashboard's Zoom start route, answering with Zoom's sign-in address. */
function startStub(url: string) {
  const start = vi.fn<(address: string, init?: RequestInit) => Promise<Response>>(async () =>
    Response.json({ url }),
  );
  vi.stubGlobal("fetch", start);
  return start;
}

describe("the Zoom card", () => {
  test("says when this dashboard has no Zoom app yet, with nothing to press", () => {
    answerQuery(api.integrations.zoom.forTeam, { ...empty, ready: false });
    renderInApp(<ZoomCard />);
    expect(screen.getByText(/not set up on this dashboard yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("before anything is connected there is nothing past to show, so no tabs", () => {
    answerQuery(api.integrations.zoom.forTeam, empty);
    renderInApp(<ZoomCard />);
    expect(screen.queryByRole("tablist")).toBeNull();
    // Your own Zoom has its own heading, like the admin part below it.
    expect(screen.getByRole("region", { name: "Your Zoom" })).toHaveTextContent(/^Your Zoom/);
  });

  test("connecting opens Zoom", async () => {
    answerQuery(api.integrations.zoom.forTeam, empty);
    const start = startStub("https://zoom.test/oauth/authorize?state=abc");
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      href: "http://localhost/settings/zoom",
      assign,
    } as Location);
    renderInApp(<ZoomCard />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Connect Zoom" }));
    expect(start).toHaveBeenCalledWith("/api/integrations/zoom/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith("https://zoom.test/oauth/authorize?state=abc"),
    );
    vi.restoreAllMocks();
  });

  test("says so when Zoom cannot be opened", async () => {
    answerQuery(api.integrations.zoom.forTeam, empty);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ message: "Unauthorized" }, { status: 401 })),
    );
    renderInApp(<ZoomCard />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Connect Zoom" }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Zoom could not be opened. Try again."),
    );
  });

  test("coming back linked puts the member's Zoom on the team and says how it went", async () => {
    window.history.replaceState(null, "", "/settings/integrations/zoom?zoom=linked");
    answerQuery(api.integrations.zoom.forTeam, empty);
    const attach = actionOf(api.integrations.zoom.attach);
    attach.mockResolvedValue("connected");
    renderInApp(<ZoomCard />);
    await waitFor(() => expect(attach).toHaveBeenCalledWith({ organizationId: TEAM.id }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Your Zoom is connected"));
    expect(window.location.search).toBe("");
  });

  test("coming back linked through the admin app puts the whole account on the team", async () => {
    window.history.replaceState(null, "", "/settings/integrations/zoom?zoomAccount=linked");
    answerQuery(api.integrations.zoom.forTeam, empty);
    const attach = actionOf(api.integrations.zoom.attach);
    attach.mockResolvedValue("not_manager");
    renderInApp(<ZoomCard />);
    await waitFor(() =>
      expect(attach).toHaveBeenCalledWith({ organizationId: TEAM.id, wholeAccount: true }),
    );
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Only a team owner or admin can connect a whole Zoom account.",
      ),
    );
  });

  test("coming back refused says the sign-in did not finish", async () => {
    window.history.replaceState(null, "", "/settings/integrations/zoom?zoom=refused");
    answerQuery(api.integrations.zoom.forTeam, empty);
    renderInApp(<ZoomCard />);
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Zoom did not finish signing you in. Try again."),
    );
  });

  test("shows the account, who else is connected, and what came in", async () => {
    answerQuery(api.integrations.zoom.forTeam, connected);
    const setAuto = mutationOf(api.integrations.zoom.setAutoImport);
    const disconnect = mutationOf(api.integrations.zoom.disconnect);
    renderInApp(<ZoomCard />);
    expect(screen.getByText("Jordan Lee")).toBeInTheDocument();
    expect(screen.getByText(/Maya Ortiz \(Maya O\)/)).toBeInTheDocument();
    // What came in sits with the past recordings, a tab away from the connection.
    expect(screen.queryByRole("link", { name: "In the Library" })).toBeNull();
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
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Your Zoom is disconnected"));
  });

  test("lists past recordings and brings one in", async () => {
    answerQuery(api.integrations.zoom.forTeam, connected);
    const list = actionOf(api.integrations.zoom.pastRecordings);
    list.mockResolvedValue([
      {
        meetingUuid: "m1",
        topic: "Podcast Taping",
        startTime: Date.UTC(2026, 10, 16, 17),
        minutes: 58,
        size: 2_000_000_000,
        brought: false,
      },
      {
        meetingUuid: "m2",
        topic: "Weekly Sync",
        startTime: Date.UTC(2026, 10, 18, 17),
        minutes: 42,
        size: 100,
        brought: true,
      },
    ]);
    const bring = actionOf(api.integrations.zoom.bringIn);
    bring.mockResolvedValue("started");
    renderInApp(<ZoomCard />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "Past Recordings" }));
    await user.click(screen.getByRole("button", { name: "Show the Last 30 Days" }));
    expect(await screen.findByText("Podcast Taping")).toBeInTheDocument();
    expect(screen.getByText(/58 min · 1\.9 GB/)).toBeInTheDocument();
    expect(screen.getByText("Brought in")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Bring in" }));
    expect(bring).toHaveBeenCalledWith({ organizationId: TEAM.id, meetingUuid: "m1" });
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Podcast Taping is on its way to the Library"),
    );
    expect(screen.getAllByText("Brought in")).toHaveLength(2);
  });

  test("coming back from Zoom says how it went, then tidies the address", async () => {
    window.history.replaceState(null, "", "/settings/zoom?zoom=taken");
    answerQuery(api.integrations.zoom.forTeam, empty);
    renderInApp(<ZoomCard />);
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "That Zoom account is already connected to another team.",
      ),
    );
    expect(window.location.search).toBe("");
  });

  describe("the whole Zoom account", () => {
    const whole = {
      zoomName: "Salt House Admin",
      zoomEmail: "admin@salthouse.test",
      connectedAt: Date.UTC(2026, 10, 19, 9),
      memberName: "Jordan Lee",
      mine: true,
    };

    test("is not shown when the dashboard has no admin Zoom app", () => {
      answerQuery(api.integrations.zoom.forTeam, empty);
      renderInApp(<ZoomCard />);
      expect(
        screen.queryByRole("region", { name: "Whole Zoom Account (Admin)" }),
      ).not.toBeInTheDocument();
    });

    test("an owner connects it through the admin app", async () => {
      answerQuery(api.integrations.zoom.forTeam, { ...empty, accountReady: true });
      const start = startStub("https://zoom.test/oauth/authorize?state=whole");
      const assign = vi.fn();
      vi.spyOn(window, "location", "get").mockReturnValue({
        ...window.location,
        href: "http://localhost/settings/zoom",
        assign,
      } as Location);
      renderInApp(<ZoomCard />);
      const region = screen.getByRole("region", { name: "Whole Zoom Account (Admin)" });
      expect(region).toHaveTextContent(/every host.s recordings come in/i);
      expect(region).toHaveTextContent(/the takewon for Admins app in Zoom/);
      // The admin row is marked as one, and nothing says connected yet.
      expect(region).toHaveTextContent(/^Whole Zoom AccountAdmin/);
      expect(region).not.toHaveTextContent(/Connected/);
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Connect Whole Zoom Account" }));
      expect(start).toHaveBeenCalledWith(
        "/api/integrations/zoom/start",
        expect.objectContaining({ body: JSON.stringify({ wholeAccount: true }) }),
      );
      await waitFor(() =>
        expect(assign).toHaveBeenCalledWith("https://zoom.test/oauth/authorize?state=whole"),
      );
      vi.restoreAllMocks();
    });

    test("a plain member is told to ask an owner or admin", () => {
      answerQuery(api.integrations.zoom.forTeam, {
        ...empty,
        accountReady: true,
        canManage: false,
      });
      renderInApp(<ZoomCard />);
      expect(
        screen.queryByRole("button", { name: "Connect Whole Zoom Account" }),
      ).not.toBeInTheDocument();
      expect(screen.getByText(/Ask a team owner or admin/)).toBeInTheDocument();
    });

    test("once connected it says who connected it, and can be disconnected", async () => {
      answerQuery(api.integrations.zoom.forTeam, {
        ...empty,
        accountReady: true,
        wholeAccount: whole,
      });
      const disconnect = mutationOf(api.integrations.zoom.disconnect);
      renderInApp(<ZoomCard />);
      const region = screen.getByRole("region", { name: "Whole Zoom Account (Admin)" });
      expect(region).toHaveTextContent(/^Whole Zoom AccountAdminConnected/);
      expect(region).toHaveTextContent(/Every host's recordings come in\. Connected by Jordan Lee/);
      // Past recordings can be listed from the whole account without a Zoom of one's own.
      await openTab("Past Recordings");
      expect(screen.getByRole("button", { name: "Show the Last 30 Days" })).toBeInTheDocument();
      await openTab("Connection");
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Disconnect" }));
      expect(disconnect).toHaveBeenCalledWith({ organizationId: TEAM.id, wholeAccount: true });
      await waitFor(() =>
        expect(toastSuccess).toHaveBeenCalledWith("The whole Zoom account is disconnected"),
      );
    });

    test("a member who did not connect it has no Disconnect", () => {
      answerQuery(api.integrations.zoom.forTeam, {
        ...empty,
        accountReady: true,
        canManage: false,
        wholeAccount: { ...whole, mine: false },
      });
      renderInApp(<ZoomCard />);
      expect(screen.queryByRole("button", { name: "Disconnect" })).not.toBeInTheDocument();
    });

    test("coming back says the whole account is connected", async () => {
      window.history.replaceState(null, "", "/settings/zoom?zoom=account_connected");
      answerQuery(api.integrations.zoom.forTeam, empty);
      renderInApp(<ZoomCard />);
      await waitFor(() =>
        expect(toastSuccess).toHaveBeenCalledWith(
          "The whole Zoom account is connected. Every host's recordings now come in",
        ),
      );
    });
  });
});
