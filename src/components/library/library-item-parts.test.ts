import { describe, expect, test } from "vitest";

import { itemParts } from "./library-item-panels";

const thumb = { id: "t", thumbnail: { platform: "youtube", version: 1 } };
const clip = { id: "c", thumbnail: null };
const file = (more: Partial<Parameters<typeof itemParts>[0]> = {}) => ({
  kind: "video",
  source: "upload",
  captionFormat: null,
  children: [thumb, clip],
  ...more,
});

describe("which tabs a library file has", () => {
  test("an uploaded video has words and a storyboard", () => {
    expect(itemParts(file())).toMatchObject({
      captions: false,
      hasWords: true,
      hasStoryboard: true,
    });
  });

  test("audio has words; only uploads get a storyboard", () => {
    expect(itemParts(file({ kind: "audio", source: "run" }))).toMatchObject({
      hasWords: true,
      hasStoryboard: false,
    });
  });

  test("a caption file has words as captions, and no storyboard", () => {
    expect(itemParts(file({ kind: "document", captionFormat: "srt" }))).toMatchObject({
      captions: true,
      hasWords: true,
      hasStoryboard: false,
    });
  });

  test("an image has neither", () => {
    expect(itemParts(file({ kind: "image" }))).toMatchObject({
      hasWords: false,
      hasStoryboard: false,
    });
  });

  test("thumbnails are kept apart from the rest made from it", () => {
    const parts = itemParts(file());
    expect(parts.thumbnails).toEqual([thumb]);
    expect(parts.made).toEqual([clip]);
  });
});
