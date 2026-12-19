import { api } from "@convex/_generated/api";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { actionOf, answerQuery, mutationOf, toastSuccess } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { LibraryItemView } from "./library-item-view";
import { CLIP, DETAIL, item, openItemTab, openWords, setUpLibrary } from "./library.test-utils";

/** A library file's page: deleting, sharing, details, tags, transcripts, B-Roll and captions. */

beforeEach(setUpLibrary);

describe("a library file", () => {
  beforeEach(() => {
    answerQuery(api.library.library.get, DETAIL);
    answerQuery(api.automations.automations.list, [{ _id: "a1", name: "Podcast clips" }]);
  });

  test("Delete asks first, then deletes the file from storage", async () => {
    answerQuery(api.library.library.get, { ...DETAIL, key: "uploads/Episode 4.mp4" });
    actionOf(api.library.files.remove).mockResolvedValue({ removed: 1, leftBehind: 0 });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const confirm = await screen.findByRole("dialog", { name: "Delete Episode 4?" });
    expect(confirm.textContent).toContain("from your storage and the library for good");
    expect(actionOf(api.library.files.remove)).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(actionOf(api.library.files.remove)).toHaveBeenCalledWith({
        organizationId: "team_1",
        keys: ["uploads/Episode 4.mp4"],
      }),
    );
  });

  test("an upload's page copies a link to it and says who shared it", async () => {
    // user-event gives the page a clipboard to copy to.
    userEvent.setup();
    answerQuery(api.library.library.get, {
      ...DETAIL,
      upload: { _id: "up_4", fileName: "Episode 4.mp4", size: 1000, sharedBy: "Pat Rivera" },
    });
    actionOf(api.library.storage.linkFor).mockResolvedValue(
      "https://files.example/episode-4.mp4?sig=1",
    );
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openItemTab("Details");
    expect(screen.getByText("Pat Rivera")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Link copied. It works for seven days."),
    );
    expect(actionOf(api.library.storage.linkFor)).toHaveBeenCalledWith({ uploadId: "up_4" });
    expect(await navigator.clipboard.readText()).toBe("https://files.example/episode-4.mp4?sig=1");
  });

  test("a file made by an automation has no upload link to copy", () => {
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openItemTab("Details");
    expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
    expect(screen.queryByText("Shared by")).toBeNull();
  });

  test("the file's numbers are one line of the details, each with its name", () => {
    answerQuery(api.library.library.get, {
      ...DETAIL,
      details: {
        duration: 412,
        hasVideo: true,
        hasAudio: true,
        width: 1920,
        height: 1080,
        fps: 29.97,
        videoCodec: "h264",
        audioCodec: "aac",
        filesize: 48 * 1024 * 1024,
      },
    });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    const facts = within(screen.getByRole("list", { name: "About the file" })).getAllByRole(
      "listitem",
    );
    expect(facts.map((fact) => fact.getAttribute("aria-label"))).toEqual([
      "Length: 6:52",
      "Picture size: 1920×1080",
      "Frame rate: 29.97 fps",
      "Format: h264",
      "Sound: aac",
      "File size: 48 MB",
    ]);
    // One line of text in the details, with each name on hover.
    expect(facts.map((fact) => fact.getAttribute("title"))).toEqual([
      "Length",
      "Picture size",
      "Frame rate",
      "Format",
      "Sound",
      "File size",
    ]);
  });

  test("a video with no sound says so", () => {
    answerQuery(api.library.library.get, {
      ...DETAIL,
      details: { duration: 6, hasVideo: true, hasAudio: false, width: 180, height: 320 },
    });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    expect(screen.getByRole("listitem", { name: "Sound: No sound" })).toBeTruthy();
  });

  test("tags are added and taken off", async () => {
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openWords();
    openItemTab("Details");
    fireEvent.change(screen.getByLabelText("Add a tag"), { target: { value: "q&a, interviews" } });
    fireEvent.submit(screen.getByLabelText("Add a tag").closest("form")!);
    await waitFor(() =>
      expect(mutationOf(api.library.library.setTags)).toHaveBeenCalledWith({
        itemId: "i1",
        tags: ["pricing", "q&a", "interviews"],
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove the tag pricing" }));
    expect(mutationOf(api.library.library.setTags)).toHaveBeenLastCalledWith({
      itemId: "i1",
      tags: [],
    });
  });

  test("an uploaded file without words yet is on its way, with nothing to press", () => {
    answerQuery(api.library.library.get, { ...DETAIL, searchable: "no", pieces: [] });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openWords();
    expect(screen.getByText(/Being transcribed\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Transcribe" })).toBeNull();
  });

  test("an uploaded video has its storyboard in a tab, drafted from what was said", () => {
    answerQuery(api.library.library.get, DETAIL);
    answerQuery(api.storyboards.storyboards.forUpload, null);
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openWords();
    openItemTab("Storyboard");
    const board = screen.getByRole("region", { name: "Storyboard" });
    expect(board.textContent).toContain("drafted from what was said");
  });

  test("a file an automation made has no storyboard of its own", () => {
    answerQuery(api.library.library.get, { ...DETAIL, source: "automation" });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openWords();
    expect(screen.queryByRole("tab", { name: "Storyboard" })).toBeNull();
  });

  test("a failed transcript can be tried again", async () => {
    answerQuery(api.library.library.get, {
      ...DETAIL,
      searchable: "failed",
      transcriptError: "No sound.",
      pieces: [],
    });
    actionOf(api.library.library.makeSearchable).mockResolvedValue(1);
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openWords();
    expect(screen.getByText("The last try did not work: No sound.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(actionOf(api.library.library.makeSearchable)).toHaveBeenCalledWith({
        organizationId: "team_1",
        itemIds: ["i1"],
      }),
    );
  });

  test("a file an automation made is transcribed by itself, with nothing to press", () => {
    answerQuery(api.library.library.get, {
      ...DETAIL,
      source: "automation",
      searchable: "no",
      pieces: [],
    });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openWords();
    expect(screen.getByText(/Being transcribed/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Transcribe" })).toBeNull();
  });

  test("a transcript that failed can be tried again", async () => {
    answerQuery(api.library.library.get, {
      ...DETAIL,
      source: "automation",
      searchable: "failed",
      pieces: [],
    });
    actionOf(api.library.library.makeSearchable).mockResolvedValue(1);
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openWords();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(actionOf(api.library.library.makeSearchable)).toHaveBeenCalledWith({
        organizationId: "team_1",
        itemIds: ["i1"],
      }),
    );
  });

  test("a video says whether Add B-Roll may use it, and it can be set by hand", async () => {
    answerQuery(api.library.library.get, {
      ...DETAIL,
      broll: { use: "auto", looked: "ready", looksLike: true, usable: true },
    });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openWords();
    openItemTab("Details");
    expect(screen.getByText(/no talking face, so Add B-Roll can use it/)).toBeTruthy();
    const picker = screen.getByRole("combobox", { name: "Use as B-Roll" });
    expect(picker.textContent).toContain("When it looks like B-Roll");
    fireEvent.click(picker);
    fireEvent.click(await screen.findByRole("option", { name: "Never" }));
    await waitFor(() =>
      expect(mutationOf(api.library.broll.setUse)).toHaveBeenCalledWith({
        organizationId: "team_1",
        itemId: "i1",
        use: "no",
      }),
    );
  });

  test("a sound file has no B-Roll setting", () => {
    answerQuery(api.library.library.get, { ...DETAIL, broll: null });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    openWords();
    expect(screen.queryByText("Use as B-Roll")).toBeNull();
  });

  test("a clip says what it was made from", () => {
    answerQuery(api.library.library.get, { ...DETAIL, ...CLIP, children: [], pieces: [] });
    renderInApp(<LibraryItemView itemId={"i2" as never} />);
    openWords();
    expect(screen.getByRole("link", { name: "V1 Episode 4" }).getAttribute("href")).toBe(
      "/library/i1",
    );
    expect(screen.getByText("Made by Podcast clips")).toBeTruthy();
  });

  test("a caption file shows its lines, each opening the video it captions at that moment", () => {
    answerQuery(api.library.library.get, {
      ...DETAIL,
      ...item("i4", "F1", "Episode 4 clip 1", {
        kind: "other",
        source: "automation",
        searchable: "ready",
      }),
      details: null,
      children: [],
      captionFormat: "srt",
      captionsFor: { _id: "i2", shortId: "C1", title: "Episode 4 clip 1" },
      pieces: [
        { start: 1, end: 3, text: "Welcome back." },
        { start: 4.5, end: 7, text: "Let's talk about pricing." },
      ],
    });
    renderInApp(<LibraryItemView itemId={"i4" as never} />);
    openWords();
    const section = screen.getByRole("region", { name: "What the captions say" });
    expect(
      within(section).getByRole("link", { name: "C1 Episode 4 clip 1" }).getAttribute("href"),
    ).toBe("/library/i2");
    const lines = within(screen.getByTestId("transcript")).getAllByRole("link");
    expect(lines.map((line) => line.getAttribute("href"))).toEqual([
      "/library/i2?t=1",
      "/library/i2?t=4",
    ]);
    expect(lines[1]!.textContent).toBe("0:04Let's talk about pricing.");
    expect(screen.queryByRole("button", { name: "Make searchable" })).toBeNull();
  });

  test("a caption file that could not be read offers to read it again", async () => {
    answerQuery(api.library.library.get, {
      ...DETAIL,
      ...item("i4", "F1", "Captions", { kind: "other", searchable: "failed" }),
      details: null,
      children: [],
      captionFormat: "ass",
      transcriptError: "The caption file could not be read.",
      pieces: [],
    });
    actionOf(api.library.library.makeSearchable).mockResolvedValue(1);
    renderInApp(<LibraryItemView itemId={"i4" as never} />);
    openWords();
    expect(screen.getByText(/could not be read/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(actionOf(api.library.library.makeSearchable)).toHaveBeenCalledWith({
        organizationId: "team_1",
        itemIds: ["i4"],
      }),
    );
  });
});
