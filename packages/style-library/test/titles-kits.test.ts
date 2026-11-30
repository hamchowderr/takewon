import {
  motionRequest,
  NO_MOTION_SETUP,
  TITLE_DESIGNS,
  TITLE_PIECE_TYPES,
  tidyMotionSetup,
} from "@takewon/automation-core";
import { describe, expect, test } from "vitest";

import {
  BUILTIN_TITLE_DESIGNS,
  BUILTIN_TITLES_KITS,
  builtinEntry,
  searchEntries,
  type TitlesKitItem,
  titleDesignId,
  withTitlesKit,
} from "../src";

const entryOf = (id: string) => builtinEntry(id);

describe("titles kits", () => {
  test("every design the toolkit draws is a library entry", () => {
    const count = TITLE_PIECE_TYPES.reduce((sum, type) => sum + TITLE_DESIGNS[type].length, 0);
    expect(BUILTIN_TITLE_DESIGNS).toHaveLength(count);
    expect(titleDesignId("lower_third", "box")).toBe("builtin:piece/lower_third-box");
    const entry = builtinEntry(titleDesignId("chapter", "corner"))!;
    expect(entry.body.toolkit).toEqual({ type: "chapter", options: { design: "corner" } });
    expect(entry.group).toBe("Title designs");
  });

  test("each kit names a real design for lower thirds, titles and chapters", () => {
    expect(BUILTIN_TITLES_KITS.length).toBeGreaterThanOrEqual(5);
    for (const kit of BUILTIN_TITLES_KITS) {
      expect(kit.kitKind).toBe("titles");
      const items = kit.body.items as TitlesKitItem[];
      expect(items.map((item) => item.role)).toEqual(["lower_third", "title", "chapter"]);
      for (const item of items) {
        const toolkit = builtinEntry(item.ref)?.body.toolkit as { type: string };
        expect(toolkit.type, item.ref).toBe(item.role);
      }
    }
  });

  test("a kit sets the designs the motion step sends, with colours left to the brand", () => {
    const kit = BUILTIN_TITLES_KITS.find((one) => one.name === "Clean Titles")!;
    const setup = withTitlesKit(NO_MOTION_SETUP, kit, entryOf);
    expect(setup.style.designs).toEqual({
      lower_third: "line",
      title: "underline",
      chapter: "line",
    });
    const request = motionRequest(
      "https://files.test/a.mp4",
      {
        pieces: [
          { type: "lower_third", start: 1, duration: 4, title: "Ana" },
          { type: "keyword", start: 6, duration: 1, title: "Big" },
        ],
        sounds: [],
      } as never,
      setup,
      { color: "#FF2A6D" },
    ) as { pieces: { design?: string }[]; style: { accent: string } };
    expect(request.pieces[0].design).toBe("line");
    expect(request.pieces[1].design).toBeUndefined();
    expect(request.style.accent).toBe("#FF2A6D");
  });

  test("designs survive tidying, and a design a piece lacks is dropped", () => {
    const tidy = tidyMotionSetup({
      ...NO_MOTION_SETUP,
      style: { ...NO_MOTION_SETUP.style, designs: { title: "news" as never, chapter: "corner" } },
    });
    expect(tidy.ok && tidy.setup.style.designs).toEqual({ chapter: "corner" });
  });

  test("kits and designs can be found by what they look like", () => {
    const found = searchEntries(BUILTIN_TITLES_KITS, { query: "news", kitKind: "titles" });
    expect(found.map((entry) => entry.name)).toContain("News Titles");
  });
});
