import { api } from "@convex/_generated/api";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { actionOf, answerQuery, mutationOf } from "@/test/convex";
import { EMPTY_LIBRARY, emptyLibrary } from "@/test/library";
import { renderInApp } from "@/test/render";

import { LibraryView } from "./library-view";

/** Files come in on the Library itself: there is no separate Uploads page. */

vi.mock("@/lib/upload", () => ({
  putWithProgress: (_url: string, _file: File, onProgress: (percent: number) => void) => {
    onProgress(10);
    return new Promise<void>(() => {});
  },
}));

const STORAGE = { bucket: "takewon", publicUrl: null, baseUrl: "https://toolkit.example" };
const EPISODE = {
  _id: "i1",
  _creationTime: 0,
  shortId: "V1",
  kind: "video",
  source: "upload",
  title: "Episode 4",
  tags: [],
  rating: null,
  duration: 412,
  automationName: null,
  parent: null,
  client: null,
  made: 0,
  searchable: "no",
};

beforeEach(() => {
  answerQuery(api.library.storage.get, STORAGE);
  answerQuery(api.library.storage.listUploads, []);
  answerQuery(api.library.links.recent, []);
  actionOf(api.library.storage.previewLinks).mockResolvedValue([]);
  actionOf(api.library.library.previewLinks).mockResolvedValue([]);
  actionOf(api.library.storage.startUpload).mockResolvedValue({
    uploadId: "u9",
    uploadUrl: "https://r2.example/put",
  });
});

describe("uploading on the Library", () => {
  test("Upload at the top opens every way in, and Choose files opens the file picker", async () => {
    answerQuery(api.library.library.list, { ...EMPTY_LIBRARY, items: [EPISODE] });
    renderInApp(<LibraryView />);
    const input = screen.getByLabelText("Choose files to upload") as HTMLInputElement;
    const clicked = vi.spyOn(input, "click");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Upload" }));
    const dialog = await screen.findByRole("dialog", { name: "Bring Files In" });
    // A tile for each place takewon brings files in from, each app opening its own page.
    const tiles = within(within(dialog).getByRole("list", { name: "Or bring it in from" }));
    expect(tiles.getByRole("button", { name: "Link" })).toBeTruthy();
    expect(tiles.getByRole("button", { name: "YouTube" })).toBeTruthy();
    expect(tiles.getByRole("link", { name: /Google Drive$/ })).toHaveAttribute(
      "href",
      "/settings/integrations/google-drive",
    );
    expect(tiles.getByRole("link", { name: /Dropbox$/ })).toHaveAttribute(
      "href",
      "/settings/integrations/dropbox",
    );
    expect(tiles.getByRole("link", { name: /Microsoft Teams$/ })).toHaveAttribute(
      "href",
      "/settings/integrations/microsoft",
    );
    expect(tiles.getAllByRole("link").map((tile) => tile.textContent)).toEqual([
      "Google Drive",
      "Dropbox",
      "OneDrive",
      "Zoom",
      "Google Meet",
      "Microsoft Teams",
    ]);
    await user.click(within(dialog).getByRole("button", { name: "Choose files" }));
    await waitFor(() => expect(clicked).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getAllByTestId("library-tile")).toHaveLength(1);
    // The panel sits on the page only for a library with nothing in it.
    expect(screen.queryByText("Nothing in the library yet")).toBeNull();
  });

  test("the Link and YouTube tiles open the field for a link", async () => {
    answerQuery(api.library.library.list, { ...EMPTY_LIBRARY, items: [EPISODE] });
    renderInApp(<LibraryView />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Upload" }));
    const dialog = await screen.findByRole("dialog", { name: "Bring Files In" });
    await user.click(within(dialog).getByRole("button", { name: "YouTube" }));
    expect(dialog).toContainElement(screen.getByLabelText("Paste a link to a video"));
    await user.click(within(dialog).getByRole("button", { name: "All the ways in" }));
    expect(screen.queryByLabelText("Paste a link to a video")).toBeNull();
  });

  test("the window closes once the link is on its way, so the page shows it coming in", async () => {
    answerQuery(api.library.library.list, { ...EMPTY_LIBRARY, items: [EPISODE] });
    mutationOf(api.library.links.bringIn).mockResolvedValue(null);
    renderInApp(<LibraryView />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Upload" }));
    const dialog = await screen.findByRole("dialog", { name: "Bring Files In" });
    await user.click(within(dialog).getByRole("button", { name: "Link" }));
    await user.type(
      screen.getByLabelText("Paste a link to a video"),
      "https://www.tiktok.com/@a/video/1",
    );
    await user.click(screen.getByRole("button", { name: "Bring in" }));
    expect(mutationOf(api.library.links.bringIn)).toHaveBeenCalledWith(
      expect.objectContaining({ url: "https://www.tiktok.com/@a/video/1", forLook: false }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("files dropped anywhere on the page go up", async () => {
    answerQuery(api.library.library.list, { ...EMPTY_LIBRARY, items: [EPISODE] });
    const { container } = renderInApp(<LibraryView />);
    const page = container.querySelector("[data-library-page]")!;
    const files = [new File(["x"], "Podcast 9.mp4", { type: "video/mp4" })];
    fireEvent.dragOver(page, { dataTransfer: { types: ["Files"], files } });
    expect(page).toHaveAttribute("data-dragging", "true");
    fireEvent.drop(page, { dataTransfer: { types: ["Files"], files } });
    expect(page).toHaveAttribute("data-dragging", "false");
    expect(
      await screen.findByRole("progressbar", { name: "Uploading Podcast 9.mp4" }),
    ).toBeInTheDocument();
    expect(actionOf(api.library.storage.startUpload)).toHaveBeenCalledWith(
      expect.objectContaining({ fileName: "Podcast 9.mp4" }),
    );
  });

  test("an empty library is the same panel on the page: drop area, then every way in", () => {
    emptyLibrary();
    renderInApp(<LibraryView />);
    expect(screen.getByText("Nothing in the library yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose files" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Or bring it in from" })).toBeInTheDocument();
    // Said once: no Upload at the top repeating the panel.
    expect(screen.queryByRole("button", { name: "Upload" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Choose files" })).toHaveLength(1);
  });

  test("without a toolkit there is nowhere for files to go, so it says so", () => {
    answerQuery(api.library.storage.get, null);
    emptyLibrary();
    renderInApp(<LibraryView />);
    expect(screen.queryByRole("button", { name: "Upload" })).toBeNull();
    expect(screen.queryByRole("list", { name: "Or bring it in from" })).toBeNull();
    expect(screen.getByRole("link", { name: "Go to your toolkit" })).toHaveAttribute("href", "/");
  });
});
