import { api } from "@convex/_generated/api";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { LocalFolders } from "@/components/app-shell/local-folders";
import { actionOf, answerQuery, mutationOf } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { folderLabels, FromThisComputerButton, insideName, mediaCount } from "./from-this-computer";

type Win = { __TAURI_INTERNALS__?: { invoke: (...args: unknown[]) => Promise<unknown> } };

function inApp(handle: (command: string, args: Record<string, unknown>) => unknown) {
  const invoke = vi.fn(async (command: unknown, args?: unknown) => {
    const answer = handle(String(command), (args ?? {}) as Record<string, unknown>);
    if (answer instanceof Error) throw answer.message;
    return answer;
  });
  (window as unknown as Win).__TAURI_INTERNALS__ = { invoke };
  return invoke;
}

const ZOOM = {
  id: "zoom",
  name: "Zoom",
  kind: "folder",
  path: "C:\\Users\\sam\\Documents\\Zoom",
  media: 3,
  onlineOnly: false,
};
const DRIVE = {
  id: "google-drive",
  name: "Google Drive",
  kind: "drive",
  path: "G:\\My Drive",
  media: null,
  onlineOnly: true,
};
const ZOOM_WATCH = {
  automationId: "source:zoom",
  automationName: "Zoom",
  organizationId: TEAM.id,
  prefix: "",
  folder: ZOOM.path,
  sourceId: "zoom",
  source: "Zoom",
  downloadOnline: false,
};

beforeEach(() => {
  answerQuery(api.library.storage.get, { bucket: "salt-house", publicUrl: null, baseUrl: "" });
});

afterEach(() => {
  delete (window as unknown as Win).__TAURI_INTERNALS__;
});

async function openWindow() {
  renderInApp(<FromThisComputerButton />);
  fireEvent.click(screen.getByRole("button", { name: /from this computer/i }));
  return await screen.findByRole("dialog", { name: "Bring in from this computer" });
}

describe("From This Computer", () => {
  test("isn't offered in a browser", () => {
    renderInApp(<FromThisComputerButton />);
    expect(screen.queryByRole("button", { name: /from this computer/i })).toBeNull();
  });

  test("waits for the signed app on a Mac", () => {
    inApp(() => null);
    const agent = vi
      .spyOn(navigator, "userAgent", "get")
      .mockReturnValue("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15");
    renderInApp(<FromThisComputerButton />);
    expect(screen.queryByRole("button", { name: /from this computer/i })).toBeNull();
    agent.mockRestore();
  });

  test("lists what the app found, and ticking Zoom starts bringing in its new recordings", async () => {
    let watches: unknown[] = [];
    const invoke = inApp((command) => {
      if (command === "found_sources") return [ZOOM, DRIVE];
      if (command === "watched_folders") return watches;
      if (command === "watch_source") {
        watches = [ZOOM_WATCH];
        return ZOOM_WATCH;
      }
      return null;
    });
    const dialog = await openWindow();
    const zoom = await within(dialog).findByRole("switch", {
      name: "Bring in new files from Zoom",
    });
    expect(within(dialog).getByText(ZOOM.path)).toBeTruthy();
    expect(within(dialog).getByText("3 videos, sounds and pictures there now")).toBeTruthy();
    expect(within(dialog).getByText("G:\\My Drive")).toBeTruthy();
    expect(zoom.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(zoom);
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("watch_source", {
        organizationId: TEAM.id,
        sourceId: "zoom",
        folder: null,
        downloadOnline: false,
      }),
    );
    await waitFor(() => expect(zoom.getAttribute("aria-checked")).toBe("true"));
  });

  test("in a synced drive the person picks the folder, and may download online-only files", async () => {
    const picked = "G:\\My Drive\\Shoots\\Week 48";
    const watch = {
      ...ZOOM_WATCH,
      automationId: `source:google-drive:${picked}`,
      automationName: "Google Drive",
      folder: picked,
      sourceId: "google-drive",
      source: "Google Drive",
    };
    let watches: unknown[] = [];
    const invoke = inApp((command, args) => {
      if (command === "found_sources") return [DRIVE];
      if (command === "watched_folders") return watches;
      if (command === "choose_source_folder") return picked;
      if (command === "watch_source") {
        watches = [{ ...watch, downloadOnline: args.downloadOnline }];
        return watches[0];
      }
      return null;
    });
    const dialog = await openWindow();
    fireEvent.click(
      within(within(dialog).getByText("Google Drive").closest("li")!).getByRole("button", {
        name: /choose a folder/i,
      }),
    );
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("choose_source_folder", { sourceId: "google-drive" }),
    );
    expect(await within(dialog).findByText("Shoots\\Week 48")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("checkbox"));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("watch_source", {
        organizationId: TEAM.id,
        sourceId: "google-drive",
        folder: picked,
        downloadOnline: true,
      }),
    );

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Stop bringing in Shoots\\Week 48" }),
    );
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("unwatch_folder", { automationId: watch.automationId }),
    );
  });

  test("any other folder can be picked", async () => {
    const invoke = inApp((command) => {
      if (command === "found_sources") return [];
      if (command === "watched_folders") return [];
      return null;
    });
    const dialog = await openWindow();
    expect(await within(dialog).findByText(/No Zoom, OBS/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: /choose a folder/i }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("choose_source_folder", { sourceId: "other" }),
    );
  });

  test("an app made before it could look says to update", async () => {
    inApp((command) => {
      if (command === "found_sources") return new Error("Command found_sources not found");
      if (command === "watched_folders") return [];
      return null;
    });
    const dialog = await openWindow();
    expect(await within(dialog).findByText(/newest version of the app/)).toBeTruthy();
  });

  test("new files from a ticked source go to Uploads in the app's folder", async () => {
    actionOf(api.library.storage.startUpload).mockResolvedValue({
      uploadId: "up1",
      uploadUrl: "https://r2.example/put",
      parts: null,
    });
    const landed = [
      {
        path: `${ZOOM.path}\\2026-11-28 Weekly call\\video1.mp4`,
        folder: "2026-11-28 Weekly call",
        name: "2026-11-28 Weekly call.mp4",
        size: 40,
        contentType: "video/mp4",
      },
    ];
    const invoke = inApp((command) => {
      if (command === "watched_folders") return [ZOOM_WATCH];
      if (command === "landed_files") return landed.splice(0);
      return null;
    });
    renderInApp(<LocalFolders />);
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("landed_sent", {
        automationId: "source:zoom",
        path: landed[0]?.path ?? `${ZOOM.path}\\2026-11-28 Weekly call\\video1.mp4`,
      }),
    );
    expect(actionOf(api.library.storage.startUpload)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      fileName: "2026-11-28 Weekly call.mp4",
      contentType: "video/mp4",
      size: 40,
      fromComputer: "Zoom",
    });
    expect(actionOf(api.library.files.startUpload)).not.toHaveBeenCalled();
    expect(mutationOf(api.library.storage.finishUpload)).toHaveBeenCalledWith({ uploadId: "up1" });
  });

  test("a file the team already has is written down as sent, not sent again", async () => {
    actionOf(api.library.storage.startUpload).mockRejectedValue(
      new ConvexError({
        code: "already_in",
        message: "A file of exactly this size is already in Uploads.",
      }),
    );
    const path = `${ZOOM.path}\\talk.mp4`;
    const landed = [{ path, folder: "", name: "talk.mp4", size: 40, contentType: "video/mp4" }];
    const invoke = inApp((command) => {
      if (command === "watched_folders") return [ZOOM_WATCH];
      if (command === "landed_files") return landed.splice(0);
      return null;
    });
    renderInApp(<LocalFolders />);
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("landed_sent", { automationId: "source:zoom", path }),
    );
    expect(invoke).not.toHaveBeenCalledWith("send_file", expect.anything());
  });

  test("plain words for counts and folder names", () => {
    expect(mediaCount(0)).toBe("Nothing there yet");
    expect(mediaCount(1)).toBe("1 video, sound or picture there now");
    expect(mediaCount(999)).toBe("999 or more videos, sounds and pictures there now");
    expect(insideName("G:\\My Drive\\Shoots", "G:\\My Drive")).toBe("Shoots");
    expect(insideName("/Users/sam/Movies", "")).toBe("/Users/sam/Movies");
  });

  test("two folders from the same app are told apart by their folder's name", () => {
    const labels = folderLabels([
      { id: "obs", name: "OBS", path: "C:\\Users\\sam\\Videos\\Content" },
      { id: "obs-2", name: "OBS", path: "C:\\Users\\sam\\Videos" },
      { id: "zoom", name: "Zoom", path: "C:\\Users\\sam\\Documents\\Zoom" },
    ]);
    expect(labels.get("obs")).toBe("OBS · Content");
    expect(labels.get("obs-2")).toBe("OBS · Videos");
    expect(labels.get("zoom")).toBe("Zoom");
  });
});
