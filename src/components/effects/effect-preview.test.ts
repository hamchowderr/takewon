import { PREVIEW_SECONDS } from "@takewon/style-library";
import { describe, expect, test } from "vitest";

import { previewNote } from "./effect-view";

describe("the line beside an effect's preview button", () => {
  test("says when the effect changed since its preview", () => {
    expect(previewNote(undefined, true)).toBe("This effect changed since this preview.");
  });

  test("names the video a ready preview was drawn on, or the newest video before one", () => {
    const ready = { status: "ready", sourceName: "Demo.mp4" } as Parameters<typeof previewNote>[0];
    expect(previewNote(ready, false)).toBe(`On ${PREVIEW_SECONDS} seconds of Demo.mp4.`);
    expect(previewNote(null, false)).toBe(
      `Drawn on ${PREVIEW_SECONDS} seconds of your newest video.`,
    );
  });
});
