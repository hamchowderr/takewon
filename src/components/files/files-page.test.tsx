import { api } from "@convex/_generated/api";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";

import { navMain } from "@/components/app-shell/app-sidebar";
import { actionOf, answerQuery, place } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { FilesPage } from "./files-page";

beforeEach(() => {
  place.pathname = "/files";
  place.search = "";
  answerQuery(api.library.storage.get, {
    bucket: "takewon",
    publicUrl: null,
    baseUrl: "https://t.example",
  });
  answerQuery(api.library.storage.listUploads, []);
  answerQuery(api.library.files.detailsIn, []);
  answerQuery(api.library.files.savedListing, null);
  actionOf(api.library.files.list).mockResolvedValue({
    bucket: "takewon",
    folders: [{ key: "Finished/", name: "Finished" }],
    files: [],
    next: null,
  });
  answerQuery(api.automations.automations.list, [{ _id: "auto_1", name: "Shorts" }]);
  answerQuery(api.library.outputs.byRun, []);
  answerQuery(api.library.outputs.byHand, []);
});

describe("Files", () => {
  test("is the one place for files: there is no Outputs page in the menu", () => {
    expect(navMain.map((item) => item.title)).not.toContain("Outputs");
    expect(navMain.map((item) => item.url)).toContain("/files");
  });

  test("opens on the folders, with upload and new folder beside the search", async () => {
    renderInApp(<FilesPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Files" })).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(await screen.findByText("Finished")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New folder" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Made by" })).not.toBeInTheDocument();
  });

  test("shows the folder as it was last read at once, while the bucket is read again", async () => {
    answerQuery(api.library.files.savedListing, {
      folders: [{ key: "Uploads/", name: "Uploads" }],
      files: [],
      next: null,
      readAt: 1,
    });
    // The bucket has not answered yet.
    actionOf(api.library.files.list).mockReturnValue(new Promise(() => {}));
    renderInApp(<FilesPage />);
    expect(await screen.findByText("Uploads")).toBeInTheDocument();
    expect(screen.queryByText("Finished")).not.toBeInTheDocument();
  });

  test("swaps in the fresh listing once the bucket answers", async () => {
    answerQuery(api.library.files.savedListing, {
      folders: [{ key: "Uploads/", name: "Uploads" }],
      files: [],
      next: null,
      readAt: 1,
    });
    renderInApp(<FilesPage />);
    expect(await screen.findByText("Finished")).toBeInTheDocument();
    expect(screen.queryByText("Uploads")).not.toBeInTheDocument();
  });

  test("does not read the bucket again when the folder was read under a minute ago", async () => {
    answerQuery(api.library.files.savedListing, {
      folders: [{ key: "Uploads/", name: "Uploads" }],
      files: [],
      next: null,
      readAt: Date.now() - 10_000,
    });
    const list = actionOf(api.library.files.list);
    renderInApp(<FilesPage />);
    expect(await screen.findByText("Uploads")).toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled();
  });

  test("Refresh reads the bucket even when the saved folder is recent", async () => {
    answerQuery(api.library.files.savedListing, {
      folders: [{ key: "Uploads/", name: "Uploads" }],
      files: [],
      next: null,
      readAt: Date.now() - 10_000,
    });
    const list = actionOf(api.library.files.list);
    renderInApp(<FilesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Finished")).toBeInTheDocument();
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  });
});
