import { api } from "@convex/_generated/api";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { actionOf, answerQuery, mutationOf, place, replaced, toastSuccess } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { LibraryView } from "./library-view";
import { missingTourTargets } from "@/test/tours";
import { LIBRARY_TOUR } from "./library-tour";
import { ACME, CLIP, EPISODE, item, LIBRARY, setUpLibrary, THEME } from "./library.test-utils";

/** The Library: every file with its short ID, where it came from, tags, stars and search. */

beforeEach(setUpLibrary);

describe("the Library page", () => {
  test("shows each file with its short ID and where it came from", async () => {
    renderInApp(<LibraryView />);
    const tiles = screen.getAllByTestId("library-tile");
    expect(tiles).toHaveLength(3);
    expect(within(tiles[0]).getByText("C1")).toBeTruthy();
    expect(within(tiles[0]).getByText("Made by Podcast clips · from V1 · 0:45")).toBeTruthy();
    expect(within(tiles[2]).getByText("Uploaded · 2 made from it · 6:52")).toBeTruthy();
    expect(within(tiles[0]).getByLabelText("4 of 5 stars")).toBeTruthy();
    await waitFor(() =>
      expect(actionOf(api.library.library.previewLinks)).toHaveBeenCalledWith({
        organizationId: "team_1",
        itemIds: ["i2", "i3", "i1"],
      }),
    );
  });

  test("a clip made for a platform says which one", () => {
    answerQuery(api.library.library.list, {
      ...LIBRARY,
      items: [{ ...CLIP, platform: "YouTube Shorts" }, THEME, EPISODE],
    });
    renderInApp(<LibraryView />);
    const tiles = screen.getAllByTestId("library-tile");
    expect(within(tiles[0]!).getByTitle("Made for YouTube Shorts")).toBeTruthy();
    expect(within(tiles[2]!).queryByTitle(/Made for/)).toBeNull();
  });

  test("filters to clips, or to a tag", () => {
    renderInApp(<LibraryView />);
    fireEvent.click(screen.getByRole("button", { name: "Clips" }));
    expect(screen.getAllByTestId("library-tile")).toHaveLength(1);
    expect(screen.getByText("1 file")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sound" }));
    expect(screen.getByText("Theme")).toBeTruthy();
  });

  test("shows who each file is for, and filters to one client or the team's own", () => {
    answerQuery(api.library.library.list, {
      ...LIBRARY,
      items: [{ ...CLIP, client: ACME }, THEME, { ...EPISODE, client: ACME }],
      clients: [ACME],
    });
    renderInApp(<LibraryView />);
    expect(
      within(screen.getAllByTestId("library-tile")[0]!).getByText(
        "Acme Coffee · Made by Podcast clips · from V1 · 0:45",
      ),
    ).toBeTruthy();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Client" }), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Acme Coffee" }));
    expect(screen.getAllByTestId("library-tile")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Client: Acme Coffee" })).toBeTruthy();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Client: Acme Coffee" }), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Your team" }));
    const tiles = screen.getAllByTestId("library-tile");
    expect(tiles).toHaveLength(1);
    expect(within(tiles[0]!).getByText("Theme")).toBeTruthy();
    // The list has a Client column.
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(screen.getByRole("columnheader", { name: "Client" })).toBeTruthy();
  });

  test("a team with no clients sees no client filter or column", () => {
    answerQuery(api.library.library.list, { ...LIBRARY, clients: [] });
    renderInApp(<LibraryView />);
    expect(screen.queryByRole("button", { name: "Client" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(screen.queryByRole("columnheader", { name: "Client" })).toBeNull();
  });

  test("the list renames a file in place and gives stars", async () => {
    renderInApp(<LibraryView />);
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(screen.getAllByTestId("library-row")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Rename A1 Theme" }));
    const box = screen.getByLabelText("Name of A1");
    fireEvent.change(box, { target: { value: "Show theme" } });
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.blur(box);
    await waitFor(() =>
      expect(mutationOf(api.library.library.rename)).toHaveBeenCalledWith({
        itemId: "i3",
        title: "Show theme",
      }),
    );
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Stars for V1" })).getByLabelText("5 stars"),
    );
    expect(mutationOf(api.library.library.setRating)).toHaveBeenCalledWith({
      itemId: "i1",
      rating: 5,
    });
  });

  test("renaming an upload says what was renamed with it", async () => {
    mutationOf(api.library.library.rename).mockResolvedValue({ followed: 2 });
    renderInApp(<LibraryView />);
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    fireEvent.click(screen.getByRole("button", { name: "Rename V1 Episode 4" }));
    const box = screen.getByLabelText("Name of V1");
    fireEvent.change(box, { target: { value: "Moon interview" } });
    fireEvent.blur(box);
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Also renamed the 2 files made from it."),
    );
  });

  test("has nothing to press to make files searchable: every one is, by itself", () => {
    renderInApp(<LibraryView />);
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Transcribe/ })).toBeNull();
    expect(
      screen.getByText(/uploaded or made by your automations, is transcribed once/),
    ).toBeTruthy();
  });

  test("filters by where uploads came from and by what is in review, with a badge", () => {
    const zoom = item("i4", "V2", "Coaching call", { from: "zoom", inReview: true });
    answerQuery(api.library.library.list, { ...LIBRARY, items: [CLIP, THEME, EPISODE, zoom] });
    renderInApp(<LibraryView />);
    fireEvent.click(screen.getByRole("button", { name: "Tiles" }));
    const tiles = () => screen.getAllByTestId("library-tile");
    expect(tiles()).toHaveLength(4);
    const call = tiles().find((tile) => tile.textContent?.includes("Coaching call"))!;
    expect(within(call).getByText("In review")).toBeTruthy();
    expect(call.textContent).toContain("From Zoom");

    fireEvent.click(screen.getByRole("button", { name: "In review" }));
    expect(tiles().map((tile) => tile.textContent)).toEqual([
      expect.stringContaining("Coaching call"),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "In review" }));
    expect(tiles()).toHaveLength(4);
  });

  test("names a video from a link by its site, never as a pasted link", () => {
    const short = item("i5", "V3", "Launch teaser", { from: "link", fromSite: "youtube.com" });
    const reel = item("i6", "V4", "Studio reel", { from: "link", fromSite: "example.org" });
    const older = item("i7", "V5", "Old link", { from: "link", fromSite: null });
    answerQuery(api.library.library.list, { ...LIBRARY, items: [EPISODE, short, reel, older] });
    renderInApp(<LibraryView />);
    fireEvent.click(screen.getByRole("button", { name: "Tiles" }));
    const tile = (title: string) =>
      screen.getAllByTestId("library-tile").find((one) => one.textContent?.includes(title))!;
    expect(tile("Launch teaser").textContent).toContain("From YouTube");
    expect(tile("Studio reel").textContent).toContain("From example.org");
    expect(tile("Old link").textContent).toContain("From a link");
    expect(document.body.textContent).not.toMatch(/Pasted link/i);
    expect(screen.getByRole("button", { name: "From" })).toBeTruthy();
  });

  test("leaves the From filter out while every upload came from a computer", () => {
    renderInApp(<LibraryView />);
    expect(screen.queryByRole("button", { name: "From" })).toBeNull();
    expect(screen.queryByRole("button", { name: "In review" })).toBeNull();
  });

  test("brings in the files the team already had, the first time", async () => {
    answerQuery(api.library.library.list, { ...LIBRARY, items: [], filled: false });
    renderInApp(<LibraryView />);
    await waitFor(() =>
      expect(mutationOf(api.library.library.fill)).toHaveBeenCalledWith({
        organizationId: "team_1",
      }),
    );
    expect(screen.getByText("Nothing in the library yet")).toBeTruthy();
  });

  test("search lists the moments something was said, each a link to that moment", async () => {
    answerQuery(api.library.library.search, ({ text }: { text?: string }) =>
      text === "pricing"
        ? [{ ...EPISODE, moments: [{ start: 751, text: "Let's talk about pricing." }] }]
        : [],
    );
    renderInApp(<LibraryView />);
    fireEvent.change(screen.getByLabelText("Search the library"), { target: { value: "pricing" } });
    // Searched once typing pauses.
    const hit = await screen.findByTestId("library-hit");
    const moment = within(hit).getByRole("link", { name: /12:31/ });
    expect(moment.getAttribute("href")).toBe("/library/i1?t=751&q=pricing");
    expect(within(hit).getByText("Let's talk about pricing.")).toBeTruthy();
  });
});

describe("the Library's Recently Made tab", () => {
  beforeEach(() => {
    place.pathname = "/library";
    place.search = "";
    answerQuery(api.automations.automations.list, [{ _id: "auto_1", name: "Shorts" }]);
    answerQuery(api.library.outputs.byRun, []);
    answerQuery(api.library.outputs.byHand, []);
  });

  test("opens on All Content", () => {
    renderInApp(<LibraryView />);
    expect(screen.getByRole("tab", { name: "All Content" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.queryByRole("combobox", { name: "Made by" })).not.toBeInTheDocument();
  });

  test("shows what automations and steps made, by run", async () => {
    place.search = "?tab=made";
    renderInApp(<LibraryView />);
    expect(screen.getByRole("tab", { name: "Recently Made" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("combobox", { name: "Made by" })).toBeInTheDocument();
    expect(await screen.findByText(/No files yet/)).toBeInTheDocument();
  });

  test("keeps the open tab in the address", async () => {
    renderInApp(<LibraryView />);
    await userEvent.setup().click(screen.getByRole("tab", { name: "Recently Made" }));
    expect(replaced).toHaveBeenLastCalledWith("/library?tab=made", { scroll: false });
  });

  test("going back to All Content clears the tab from the address", async () => {
    place.search = "?tab=made";
    renderInApp(<LibraryView />);
    await userEvent.setup().click(screen.getByRole("tab", { name: "All Content" }));
    expect(replaced).toHaveBeenLastCalledWith("/library", { scroll: false });
  });
});

describe("the tour of the library", () => {
  test("has a place on the page for every part it points at, files and filters too", () => {
    renderInApp(<LibraryView />);
    expect(missingTourTargets(LIBRARY_TOUR, { includeOptional: true })).toEqual([]);
  });
});
