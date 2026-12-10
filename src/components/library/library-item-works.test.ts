import { describe, expect, test, vi } from "vitest";

import { itemWorks } from "./library-item-panels";

type Item = Parameters<typeof itemWorks>[0];
type Translation = Parameters<typeof itemWorks>[1][number];

const item = (fields: Partial<Item>): Item =>
  ({
    kind: "video",
    source: "upload",
    captionFormat: null,
    searchable: "ready",
    pieces: [{ start: 0, end: 1, text: "hello" }],
    storyboardDrafted: false,
    broll: null,
    ...fields,
  }) as unknown as Item;

describe("what is being done with a file", () => {
  test("an uploaded video shows its transcript and storyboard", () => {
    const works = itemWorks(item({ storyboardDrafted: true }), [], vi.fn());
    expect(works.map((work) => [work.label, work.state])).toEqual([
      ["Transcript and SRT", "ready"],
      ["Storyboard", "ready"],
    ]);
  });

  test("the storyboard waits for the transcript, and says when nothing was said", () => {
    expect(itemWorks(item({ searchable: "working" }), [], vi.fn())[1]).toMatchObject({
      state: "waiting",
      note: "Waits for the transcript",
    });
    expect(itemWorks(item({ pieces: [] }), [], vi.fn())).toEqual([
      expect.objectContaining({ note: "Nothing was said" }),
      expect.objectContaining({ state: "waiting", note: "Nothing was said" }),
    ]);
  });

  test("a caption file has caption lines and no storyboard", () => {
    const works = itemWorks(
      item({ kind: "other", captionFormat: "srt" } as Partial<Item>),
      [],
      vi.fn(),
    );
    expect(works.map((work) => work.label)).toEqual(["Caption lines"]);
  });

  test("a translation opens the words in its language", () => {
    const open = vi.fn();
    const works = itemWorks(
      item({}),
      [{ language: "es", name: "Spanish", status: "working" } as unknown as Translation],
      open,
    );
    const spanish = works.find((work) => work.label === "Spanish subtitles");
    spanish?.onOpen?.();
    expect(open).toHaveBeenCalledWith("words", "es");
  });

  test("an image has nothing being done with it", () => {
    expect(itemWorks(item({ kind: "image" }), [], vi.fn())).toEqual([]);
  });
});
