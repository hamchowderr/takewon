import { api } from "@convex/_generated/api";
import { ONEDRIVE_SCOPES } from "@convex/lib/microsoftScopes";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import {
  actionOf,
  answerQuery,
  mutationOf,
  toastError,
  toastInfo,
  toastSuccess,
} from "@/test/convex";
import { openTab, renderInApp, TEAM } from "@/test/render";

const linkSocial = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth-client", () => ({ authClient: { linkSocial } }));

import { OneDriveCard } from "./onedrive-card";

const empty = { ready: true, me: null, others: [], imports: [], sends: [] };
const me = {
  name: "Jordan Lee",
  email: "jordan@salthouse.test",
  connectedAt: Date.UTC(2026, 11, 3, 18),
  autoImport: true,
  needsReconnect: false,
  folders: [] as { _id: string; folderId: string; path: string }[],
};

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("the OneDrive card", () => {
  test("says when this dashboard has no Microsoft app yet, with nothing to press", () => {
    answerQuery(api.integrations.oneDrive.forTeam, { ...empty, ready: false });
    renderInApp(<OneDriveCard />);
    expect(screen.getByText(/not set up on this dashboard yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("connecting opens Microsoft's sign-in, with nothing to paste", async () => {
    answerQuery(api.integrations.oneDrive.forTeam, empty);
    linkSocial.mockResolvedValue({
      data: { url: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?x=1" },
      error: null,
    });
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      href: "http://localhost/settings/integrations/onedrive",
      assign,
    } as Location);
    renderInApp(<OneDriveCard />);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Connect OneDrive" }));
    expect(linkSocial).toHaveBeenCalledWith({
      provider: "microsoft",
      scopes: ONEDRIVE_SCOPES,
      callbackURL: "/settings/integrations/onedrive?onedrive=linked",
      errorCallbackURL: "/settings/integrations/onedrive?onedrive=refused",
      disableRedirect: true,
    });
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?x=1",
      ),
    );
    vi.restoreAllMocks();
  });

  test("coming back says how it went, once", () => {
    window.history.replaceState(null, "", "/settings/integrations/onedrive?onedrive=taken_here");
    answerQuery(api.integrations.oneDrive.forTeam, empty);
    renderInApp(<OneDriveCard />);
    expect(toastError).toHaveBeenCalledWith(
      "Someone else on the team has already connected that OneDrive.",
    );
    expect(window.location.search).toBe("");
  });

  test("coming back linked puts the OneDrive on the team", async () => {
    window.history.replaceState(null, "", "/settings/integrations/onedrive?onedrive=linked");
    answerQuery(api.integrations.oneDrive.forTeam, empty);
    const attach = actionOf(api.integrations.oneDrive.attach);
    attach.mockResolvedValue("connected");
    renderInApp(<OneDriveCard />);
    await waitFor(() => expect(attach).toHaveBeenCalledWith({ organizationId: TEAM.id }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Your OneDrive is connected."));
  });

  test("shows the account and teammates, switches auto import, and disconnects", async () => {
    answerQuery(api.integrations.oneDrive.forTeam, {
      ...empty,
      me,
      others: [{ name: "Maya O", memberName: "Maya Ortiz" }],
    });
    const setAuto = mutationOf(api.integrations.oneDrive.setAutoImport);
    const disconnect = mutationOf(api.integrations.oneDrive.disconnect);
    renderInApp(<OneDriveCard />);
    // Connected, the page opens on Folders; the account is on Connection.
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Folders",
      "Connection",
    ]);
    await openTab("Connection");
    expect(screen.getByText("Jordan Lee")).toBeInTheDocument();
    expect(screen.getByText(/Maya Ortiz \(Maya O\)/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("switch", { name: "Bring In New Files by Themselves" }));
    expect(setAuto).toHaveBeenCalledWith({ organizationId: TEAM.id, autoImport: false });
    await user.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(disconnect).toHaveBeenCalledWith({ organizationId: TEAM.id });
  });

  test("asks to connect again when Microsoft stopped accepting the sign-in", () => {
    answerQuery(api.integrations.oneDrive.forTeam, {
      ...empty,
      me: { ...me, needsReconnect: true },
    });
    renderInApp(<OneDriveCard />);
    expect(screen.getByText(/stopped accepting your sign-in/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect Again" })).toBeInTheDocument();
  });

  test("folders with media are a tab away, fullest first, with what is new in each", async () => {
    answerQuery(api.integrations.oneDrive.forTeam, { ...empty, me });
    let finish: (value: unknown) => void = () => {};
    actionOf(api.integrations.oneDriveFiles.scan).mockReturnValue(
      new Promise((done) => (finish = done)),
    );
    renderInApp(<OneDriveCard />);
    await openTab("Folders");
    expect(screen.getByText("Reading your OneDrive")).toBeInTheDocument();
    finish({
      folders: [
        {
          folderId: "f-raw",
          path: "/Raw footage",
          name: "Raw footage",
          files: 12,
          fresh: 12,
          watched: false,
        },
        {
          folderId: "f-day1",
          path: "/Raw footage/Day 1",
          name: "Day 1",
          files: 5,
          fresh: 2,
          watched: false,
        },
        { folderId: "root", path: "/", name: "OneDrive", files: 1, fresh: 0, watched: false },
      ],
      partial: false,
    });
    expect(await screen.findByText("12 files")).toBeInTheDocument();
    expect(screen.getByText("2 new of 5")).toBeInTheDocument();
    expect(screen.getByText("All in the Library")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Bring in All of OneDrive" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bring In" })).toBeDisabled();
  });

  test("ticking folders and pressing one button brings them in, then reads the list again", async () => {
    answerQuery(api.integrations.oneDrive.forTeam, { ...empty, me });
    const scan = actionOf(api.integrations.oneDriveFiles.scan);
    scan.mockResolvedValue({
      folders: [
        {
          folderId: "f-raw",
          path: "/Raw footage",
          name: "Raw footage",
          files: 12,
          fresh: 12,
          watched: false,
        },
        {
          folderId: "f-day1",
          path: "/Raw footage/Day 1",
          name: "Day 1",
          files: 5,
          fresh: 2,
          watched: false,
        },
      ],
      partial: false,
    });
    const pull = actionOf(api.integrations.oneDriveFiles.pullIn);
    pull.mockResolvedValue({ watching: 2, started: 14, more: true });
    renderInApp(<OneDriveCard />);
    const user = userEvent.setup();
    await openTab("Folders");
    await user.click(await screen.findByRole("checkbox", { name: "Bring in /Raw footage" }));
    await user.click(screen.getByRole("checkbox", { name: "Bring in /Raw footage/Day 1" }));
    expect(screen.getByText("2 folders ticked")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Bring In 2 Folders" }));
    expect(pull).toHaveBeenCalledWith({ organizationId: TEAM.id, folderIds: ["f-raw", "f-day1"] });
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("14 files on the way to the Library"),
    );
    expect(toastInfo).toHaveBeenCalledWith(
      "More files are waiting. Press Bring In again for the rest.",
    );
    await waitFor(() => expect(scan).toHaveBeenCalledTimes(2));
  });

  test("unticking a watched folder stops watching it, and shows what came in", async () => {
    answerQuery(api.integrations.oneDrive.forTeam, {
      ...empty,
      me: { ...me, folders: [{ _id: "w1", folderId: "f-gone", path: "/Old shoot" }] },
      imports: [
        { _id: "i1", name: "clip.mp4", path: "/Raw footage/clip.mp4", status: "done", error: null },
        {
          _id: "i2",
          name: "gone.mov",
          path: "/Raw footage/gone.mov",
          status: "failed",
          error: "The file is no longer in OneDrive.",
        },
      ],
    });
    actionOf(api.integrations.oneDriveFiles.scan).mockResolvedValue({
      folders: [],
      partial: false,
    });
    const remove = mutationOf(api.integrations.oneDriveFiles.removeFolder);
    renderInApp(<OneDriveCard />);
    const user = userEvent.setup();
    await openTab("Folders");
    const folders = screen.getByRole("region", { name: "Folders With Media" });
    // A watched folder with no media in it now still shows, so it can be unticked.
    await user.click(await within(folders).findByRole("checkbox", { name: "Bring in /Old shoot" }));
    await user.click(within(folders).getByRole("button", { name: "Stop Watching 1 Folder" }));
    expect(remove).toHaveBeenCalledWith({ folderId: "w1" });
    const came = screen.getByRole("region", { name: "Brought in from OneDrive" });
    expect(within(came).getByRole("link", { name: "In the Library" })).toHaveAttribute(
      "href",
      "/library",
    );
    expect(within(came).getByText("The file is no longer in OneDrive.")).toBeInTheDocument();
  });

  test("when OneDrive cannot be read it says so and can try again", async () => {
    answerQuery(api.integrations.oneDrive.forTeam, { ...empty, me });
    const scan = actionOf(api.integrations.oneDriveFiles.scan);
    scan.mockRejectedValueOnce(new Error("down"));
    scan.mockResolvedValue({ folders: [], partial: false });
    renderInApp(<OneDriveCard />);
    const user = userEvent.setup();
    await openTab("Folders");
    await user.click(await screen.findByRole("button", { name: "Try Again" }));
    expect(toastError).toHaveBeenCalled();
    expect(
      await screen.findByText(/No videos, sounds or pictures in your OneDrive yet/),
    ).toBeInTheDocument();
  });

  test("a very big OneDrive says only part was read, and folders can be searched", async () => {
    answerQuery(api.integrations.oneDrive.forTeam, { ...empty, me });
    actionOf(api.integrations.oneDriveFiles.scan).mockResolvedValue({
      folders: Array.from({ length: 10 }, (_, i) => ({
        folderId: `f${i}`,
        path: `/Shoot ${i + 1}`,
        name: `Shoot ${i + 1}`,
        files: 3,
        fresh: 3,
        watched: false,
      })),
      partial: true,
    });
    renderInApp(<OneDriveCard />);
    await openTab("Folders");
    expect(await screen.findByText(/only the first part was read/)).toBeInTheDocument();
    await userEvent
      .setup()
      .type(screen.getByRole("textbox", { name: "Search Folders" }), "shoot 10");
    expect(screen.getByText("Shoot 10")).toBeInTheDocument();
    expect(screen.queryByText("Shoot 2")).toBeNull();
  });

  test("lists files sent to OneDrive, opens a sent one, and sends a failed one again", async () => {
    answerQuery(api.integrations.oneDrive.forTeam, {
      ...empty,
      me,
      sends: [
        {
          _id: "s1",
          name: "short-1.mp4",
          automationName: "Weekly shorts",
          folder: "/takewon/Weekly shorts",
          oneDrivePath: "/takewon/Weekly shorts/short-1.mp4",
          webUrl: "https://onedrive.test/view/1",
          size: 100,
          offset: 100,
          status: "done",
          error: null,
        },
        {
          _id: "s2",
          name: "short-2.mp4",
          automationName: "Weekly shorts",
          folder: "/takewon/Weekly shorts",
          oneDrivePath: null,
          webUrl: null,
          size: 200,
          offset: 80,
          status: "sending",
          error: null,
        },
        {
          _id: "s3",
          name: "short-3.mp4",
          automationName: "Weekly shorts",
          folder: "/takewon/Weekly shorts",
          oneDrivePath: null,
          webUrl: null,
          size: 0,
          offset: 0,
          status: "failed",
          error: "The OneDrive is full, so the file could not be added.",
        },
      ],
    });
    actionOf(api.integrations.oneDriveFiles.scan).mockResolvedValue({
      folders: [],
      partial: false,
    });
    const again = mutationOf(api.integrations.oneDriveSend.sendAgain);
    renderInApp(<OneDriveCard />);
    await openTab("Folders");
    const sent = screen.getByRole("region", { name: "Sent to OneDrive" });
    expect(within(sent).getByRole("link", { name: "Open in OneDrive" })).toHaveAttribute(
      "href",
      "https://onedrive.test/view/1",
    );
    expect(within(sent).getByText("Sending 40%")).toBeInTheDocument();
    expect(within(sent).getByText(/OneDrive is full/)).toBeInTheDocument();
    await userEvent.setup().click(within(sent).getByRole("button", { name: "Send Again" }));
    expect(again).toHaveBeenCalledWith({ sendId: "s3" });
  });
});
