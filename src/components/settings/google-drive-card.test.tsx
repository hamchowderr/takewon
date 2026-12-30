import { api } from "@convex/_generated/api";
import { GOOGLE_DRIVE_SCOPES } from "@convex/lib/googleDrive";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import { actionOf, answerQuery, mutationOf, toastError, toastSuccess } from "@/test/convex";
import { openTab, renderInApp, TEAM } from "@/test/render";

const linkSocial = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth-client", () => ({ authClient: { linkSocial } }));

import { GoogleDriveCard } from "./google-drive-card";

const empty = { ready: true, me: null, others: [], imports: [] };
const connected = {
  ...empty,
  me: {
    googleName: "Jordan Lee",
    googleEmail: "jordan@salthouse.test",
    connectedAt: Date.UTC(2026, 10, 19, 18),
    autoImport: true,
    signInLost: false,
    folders: [{ _id: "f1", folderId: "raw1", name: "Raw footage" }],
  },
  others: [{ googleName: "Maya O", memberName: "Maya Ortiz" }],
  imports: [
    { _id: "i1", name: "Interview.mov", status: "done", error: null },
    { _id: "i2", name: "Broll.mp4", status: "failed", error: "The file is no longer in Drive." },
  ],
};
const sends = [
  {
    _id: "s1",
    name: "Space clip.mp4",
    automationName: "Weekly shorts",
    size: 100,
    offset: 40,
    status: "sending",
    error: null,
  },
  {
    _id: "s2",
    name: "Moon clip.mp4",
    automationName: "Weekly shorts",
    size: 100,
    offset: 0,
    status: "failed",
    error: "The Google Drive is full, so the file could not be added.",
  },
];

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("the Google Drive card", () => {
  test("says when this dashboard has no Google sign-in yet, with nothing to press", () => {
    answerQuery(api.integrations.googleDrive.forTeam, { ...empty, ready: false });
    answerQuery(api.integrations.googleDriveSend.recent, []);
    renderInApp(<GoogleDriveCard />);
    expect(screen.getByText(/not set up on this dashboard yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("connecting links Google with Drive's access through Better Auth and opens it", async () => {
    answerQuery(api.integrations.googleDrive.forTeam, empty);
    answerQuery(api.integrations.googleDriveSend.recent, []);
    linkSocial.mockResolvedValue({
      data: { url: "https://accounts.google.com/o/oauth2/v2/auth?state=abc" },
      error: null,
    });
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      href: "http://localhost/settings/integrations/google-drive",
      assign,
    } as Location);
    renderInApp(<GoogleDriveCard />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Connect Google Drive" }));
    expect(linkSocial).toHaveBeenCalledWith({
      provider: "google-workspace",
      scopes: GOOGLE_DRIVE_SCOPES,
      callbackURL: "/settings/integrations/google-drive?drive=linked",
      errorCallbackURL: "/settings/integrations/google-drive?drive=refused",
      disableRedirect: true,
    });
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/v2/auth?state=abc"),
    );
    vi.restoreAllMocks();
  });

  test("back from Google, the linked account is put on the team", async () => {
    window.history.replaceState(null, "", "/settings/integrations/google-drive?drive=linked");
    answerQuery(api.integrations.googleDrive.forTeam, empty);
    answerQuery(api.integrations.googleDriveSend.recent, []);
    const attach = actionOf(api.integrations.googleDrive.attach);
    attach.mockResolvedValue("missing_access");
    renderInApp(<GoogleDriveCard />);
    expect(attach).toHaveBeenCalledWith({ organizationId: TEAM.id });
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Google Drive needs both boxes ticked on Google's page to read and send files. Try again.",
      ),
    );
    expect(window.location.search).toBe("");
  });

  test("coming back says how it went, once", () => {
    window.history.replaceState(
      null,
      "",
      "/settings/integrations/google-drive?drive=missing_access",
    );
    answerQuery(api.integrations.googleDrive.forTeam, empty);
    answerQuery(api.integrations.googleDriveSend.recent, []);
    renderInApp(<GoogleDriveCard />);
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/both boxes ticked/));
    expect(window.location.search).toBe("");
  });

  test("a lost sign-in asks to connect again", () => {
    answerQuery(api.integrations.googleDrive.forTeam, {
      ...connected,
      me: { ...connected.me, signInLost: true },
    });
    answerQuery(api.integrations.googleDriveSend.recent, []);
    actionOf(api.integrations.googleDrive.scan).mockResolvedValue({ folders: [], partial: false });
    renderInApp(<GoogleDriveCard />);
    expect(screen.getByText(/stopped accepting your sign-in/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect Again" })).toBeInTheDocument();
  });

  test("shows the account, folders, what came in and what was sent", async () => {
    answerQuery(api.integrations.googleDrive.forTeam, connected);
    answerQuery(api.integrations.googleDriveSend.recent, sends);
    const setAuto = mutationOf(api.integrations.googleDrive.setAutoImport);
    const remove = mutationOf(api.integrations.googleDrive.removeFolder);
    const again = mutationOf(api.integrations.googleDriveSend.sendAgain);
    actionOf(api.integrations.googleDrive.scan).mockResolvedValue({
      folders: [
        { folderId: "raw1", name: "Raw footage", files: 4, fresh: 0, watched: true },
        { folderId: "pod2", name: "Podcast", files: 3, fresh: 2, watched: false },
      ],
      partial: false,
    });
    renderInApp(<GoogleDriveCard />);
    // Connected, the page opens on Folders; the account is on Connection.
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Folders",
      "Connection",
    ]);
    await openTab("Connection");
    expect(screen.getByText("Jordan Lee")).toBeInTheDocument();
    expect(screen.getByText(/Maya Ortiz \(Maya O\)/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("switch"));
    expect(setAuto).toHaveBeenCalledWith({ organizationId: TEAM.id, autoImport: false });
    await openTab("Folders");
    const folders = screen.getByRole("region", { name: "Folders With Media" });
    expect(await within(folders).findByText("Podcast")).toBeInTheDocument();
    expect(within(folders).getByText("2 new of 3")).toBeInTheDocument();
    const came = screen.getByRole("region", { name: "Brought in from Google Drive" });
    expect(within(came).getByRole("link", { name: "In the Library" })).toHaveAttribute(
      "href",
      "/library",
    );
    expect(within(came).getByText("The file is no longer in Drive.")).toBeInTheDocument();
    const sent = screen.getByRole("region", { name: "Sent to Google Drive" });
    expect(within(sent).getByText("Sending 40%")).toBeInTheDocument();
    await user.click(within(sent).getByRole("button", { name: "Send Again" }));
    expect(again).toHaveBeenCalledWith({ sendId: "s2" });

    await user.click(within(folders).getByRole("checkbox", { name: "Bring in Raw footage" }));
    await user.click(within(folders).getByRole("button", { name: "Stop Watching 1 Folder" }));
    expect(remove).toHaveBeenCalledWith({ folderId: "f1" });
  });

  test("ticking folders brings them in by their Drive ids", async () => {
    answerQuery(api.integrations.googleDrive.forTeam, {
      ...connected,
      me: { ...connected.me, folders: [] },
    });
    answerQuery(api.integrations.googleDriveSend.recent, []);
    actionOf(api.integrations.googleDrive.scan).mockResolvedValue({
      folders: [{ folderId: "pod2", name: "Podcast", files: 3, fresh: 3, watched: false }],
      partial: false,
    });
    const pull = actionOf(api.integrations.googleDrive.pullIn);
    pull.mockResolvedValue({ watching: 1, started: 3, more: false });
    renderInApp(<GoogleDriveCard />);
    await openTab("Folders");
    const folders = screen.getByRole("region", { name: "Folders With Media" });
    const user = userEvent.setup();
    await user.click(await within(folders).findByRole("checkbox", { name: "Bring in Podcast" }));
    await user.click(within(folders).getByRole("button", { name: "Bring In 1 Folder" }));
    expect(pull).toHaveBeenCalledWith({ organizationId: TEAM.id, folderIds: ["pod2"] });
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("3 files on the way to the Library"),
    );
  });

  test("the last folder list shows straight away while Drive is read again", async () => {
    answerQuery(api.integrations.googleDrive.forTeam, {
      ...connected,
      me: {
        ...connected.me,
        lastScan: {
          folders: [{ folderId: "pod2", name: "Podcast", files: 3, fresh: 3 }],
          partial: false,
        },
      },
    });
    answerQuery(api.integrations.googleDriveSend.recent, []);
    actionOf(api.integrations.googleDrive.scan).mockReturnValue(new Promise(() => {}));
    renderInApp(<GoogleDriveCard />);
    await openTab("Folders");
    const folders = screen.getByRole("region", { name: "Folders With Media" });
    expect(within(folders).getByText("Podcast")).toBeInTheDocument();
    expect(within(folders).getByText("3 files")).toBeInTheDocument();
    expect(within(folders).getByText(/Checking Drive for changes/)).toBeInTheDocument();
    expect(within(folders).queryByLabelText("Reading your Google Drive")).toBeNull();
  });
});
