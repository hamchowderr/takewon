import { expect, test } from "vitest";
import type { Doc } from "../../_generated/dataModel";
import { brollOf, transcriptErrorOf } from "./item";

const item = (fields: Partial<Doc<"libraryItems">>) => fields as Doc<"libraryItems">;

test("only a video says how it is used as B-Roll", () => {
  expect(brollOf(item({ kind: "image" }))).toBeNull();
  expect(brollOf(item({ kind: "video" }))).toEqual({
    use: "auto",
    looked: null,
    looksLike: null,
    usable: false,
  });
  expect(
    brollOf(item({ kind: "video", look: { status: "ready", brollLike: true } as never })),
  ).toEqual({ use: "auto", looked: "ready", looksLike: true, usable: true });
});

test("a transcript error shows only when the transcript failed", () => {
  expect(transcriptErrorOf(item({}))).toBeNull();
  expect(
    transcriptErrorOf(item({ transcript: { status: "failed", error: "No sound" } as never })),
  ).toBe("No sound");
  expect(transcriptErrorOf(item({ transcript: { status: "failed" } as never }))).toBeNull();
  expect(
    transcriptErrorOf(item({ transcript: { status: "done", error: "old" } as never })),
  ).toBeNull();
});
