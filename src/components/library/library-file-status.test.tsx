import { api } from "@convex/_generated/api";
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { LibraryItemView } from "./library-item-view";
import { DETAIL, setUpLibrary } from "./library.test-utils";

/** The chips that show what is being done with a library file. */

beforeEach(setUpLibrary);

describe("what is being done with a file, in colour", () => {
  beforeEach(() => {
    answerQuery(api.automations.automations.list, []);
    answerQuery(api.storyboards.storyboards.forUpload, null);
  });

  const chip = (name: RegExp) =>
    within(screen.getByRole("list", { name: "What is being done with this file" })).getByRole(
      "button",
      { name },
    );

  test("an upload being transcribed shows it in progress, its storyboard waiting", () => {
    answerQuery(api.library.library.get, {
      ...DETAIL,
      searchable: "working",
      pieces: [],
      storyboardDrafted: false,
    });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    const said = chip(/^Transcript and SRT/);
    expect(said.getAttribute("aria-label")).toBe("Transcript and SRT: In progress");
    expect(said.getAttribute("data-state")).toBe("working");
    expect(chip(/^Storyboard/).getAttribute("aria-label")).toBe(
      "Storyboard: Waits for the transcript",
    );
    expect(chip(/^Storyboard/).getAttribute("data-state")).toBe("waiting");
  });

  test("once the words are in: ready, the storyboard drafting, then ready too", () => {
    answerQuery(api.library.library.get, { ...DETAIL, storyboardDrafted: false });
    const { unmount } = renderInApp(<LibraryItemView itemId={"i1" as never} />);
    expect(chip(/^Transcript and SRT/).getAttribute("data-state")).toBe("ready");
    expect(chip(/^Storyboard/).getAttribute("data-state")).toBe("working");
    unmount();
    answerQuery(api.library.library.get, { ...DETAIL, storyboardDrafted: true });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    expect(chip(/^Storyboard/).getAttribute("aria-label")).toBe("Storyboard: Ready");
  });

  test("a failed transcript shows red, and a chip opens the place it shows", () => {
    answerQuery(api.library.library.get, {
      ...DETAIL,
      searchable: "failed",
      transcriptError: "No sound.",
      pieces: [],
      storyboardDrafted: false,
    });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    expect(chip(/^Transcript and SRT/).getAttribute("aria-label")).toBe(
      "Transcript and SRT: Did not work",
    );
    fireEvent.click(chip(/^Storyboard/));
    expect(screen.getByRole("tab", { name: "Storyboard" }).getAttribute("data-state")).toBe(
      "active",
    );
    fireEvent.click(chip(/^Transcript and SRT/));
    expect(screen.getByText("The last try did not work: No sound.")).toBeTruthy();
  });

  test("translations and the B-Roll check have their own chips", () => {
    answerQuery(api.library.library.get, {
      ...DETAIL,
      storyboardDrafted: true,
      broll: { use: "auto", looked: "working", looksLike: null, usable: false },
    });
    answerQuery(api.review.translations.list, [
      { _id: "t1", language: "es", name: "Spanish", status: "working", cues: [], total: 4 },
    ]);
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    expect(chip(/^Spanish subtitles/).getAttribute("data-state")).toBe("working");
    expect(chip(/^B-Roll check/).getAttribute("aria-label")).toBe("B-Roll check: In progress");
    fireEvent.click(chip(/^B-Roll check/));
    expect(screen.getByRole("combobox", { name: "Use as B-Roll" })).toBeTruthy();
  });

  test("a picture has no chips and opens on its details", () => {
    answerQuery(api.library.library.get, {
      ...DETAIL,
      kind: "image",
      children: [],
      pieces: [],
      broll: null,
      storyboardDrafted: false,
    });
    renderInApp(<LibraryItemView itemId={"i1" as never} />);
    expect(screen.queryByRole("list", { name: "What is being done with this file" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Details" }).getAttribute("data-state")).toBe("active");
    expect(screen.queryByRole("tab", { name: "Transcript" })).toBeNull();
  });
});
