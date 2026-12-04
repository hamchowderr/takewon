import { api } from "@convex/_generated/api";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import { answerQuery, mutationOf, toastError, toastSuccess } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { OneDriveCard } from "./onedrive-card";

const empty = { ready: true, me: null, others: [] };
const me = {
  name: "Jordan Lee",
  email: "jordan@salthouse.test",
  connectedAt: Date.UTC(2026, 11, 3, 18),
  autoImport: true,
  needsReconnect: false,
};

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("the OneDrive card", () => {
  test("says when this dashboard has no Microsoft app yet, with nothing to press", () => {
    answerQuery(api.oneDrive.forTeam, { ...empty, ready: false });
    renderInApp(<OneDriveCard />);
    expect(screen.getByText(/not set up on this dashboard yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("connecting opens Microsoft's sign-in, with nothing to paste", async () => {
    answerQuery(api.oneDrive.forTeam, empty);
    const start = mutationOf(api.oneDrive.startLink);
    start.mockResolvedValue("https://login.microsoftonline.com/common/oauth2/v2.0/authorize?x=1");
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      href: "http://localhost/settings/integrations/onedrive",
      assign,
    } as Location);
    renderInApp(<OneDriveCard />);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Connect OneDrive" }));
    expect(start).toHaveBeenCalledWith({ organizationId: TEAM.id });
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?x=1",
      ),
    );
    vi.restoreAllMocks();
  });

  test("coming back says how it went, once", () => {
    window.history.replaceState(null, "", "/settings/integrations/onedrive?onedrive=taken_here");
    answerQuery(api.oneDrive.forTeam, empty);
    renderInApp(<OneDriveCard />);
    expect(toastError).toHaveBeenCalledWith(
      "Someone else on the team has already connected that OneDrive.",
    );
    expect(window.location.search).toBe("");

    window.history.replaceState(null, "", "/settings/integrations/onedrive?onedrive=connected");
    renderInApp(<OneDriveCard />);
    expect(toastSuccess).toHaveBeenCalledWith("Your OneDrive is connected.");
  });

  test("shows the account and teammates, switches auto import, and disconnects", async () => {
    answerQuery(api.oneDrive.forTeam, {
      ...empty,
      me,
      others: [{ name: "Maya O", memberName: "Maya Ortiz" }],
    });
    const setAuto = mutationOf(api.oneDrive.setAutoImport);
    const disconnect = mutationOf(api.oneDrive.disconnect);
    renderInApp(<OneDriveCard />);
    expect(screen.getByText("Jordan Lee")).toBeInTheDocument();
    expect(screen.getByText(/Maya Ortiz \(Maya O\)/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("switch", { name: "Bring in new files by themselves" }));
    expect(setAuto).toHaveBeenCalledWith({ organizationId: TEAM.id, autoImport: false });
    await user.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(disconnect).toHaveBeenCalledWith({ organizationId: TEAM.id });
  });

  test("asks to connect again when Microsoft stopped accepting the sign-in", () => {
    answerQuery(api.oneDrive.forTeam, { ...empty, me: { ...me, needsReconnect: true } });
    renderInApp(<OneDriveCard />);
    expect(screen.getByText(/stopped accepting your sign-in/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect again" })).toBeInTheDocument();
  });
});
