import { motionRequest, NO_MOTION_SETUP, TITLE_DESIGNS } from "@takewon/automation-core";
import { describe, expect, test } from "vitest";

import {
  BUILTIN_END_DESIGNS,
  BUILTIN_END_SCREEN_KITS,
  BUILTIN_QUOTE_KITS,
  builtinEntry,
  type EndKitItem,
  searchEntries,
  titleDesignId,
  withEndKit,
} from "../src";

const entryOf = (id: string) => builtinEntry(id);
const kit = (slug: string) => builtinEntry(`builtin:kit/${slug}`)!;

describe("end screen and quote kits", () => {
  test("every follow card and quote design the toolkit draws is a library entry", () => {
    expect(BUILTIN_END_DESIGNS).toHaveLength(
      TITLE_DESIGNS.follow.length + TITLE_DESIGNS.quote.length,
    );
    expect(builtinEntry(titleDesignId("follow", "full"))!.body.toolkit).toEqual({
      type: "follow",
      options: { design: "full" },
    });
    expect(builtinEntry(titleDesignId("quote", "big"))!.group).toBe("Quote designs");
  });

  test("each kit names a real design of its piece", () => {
    for (const [kits, role, kitKind] of [
      [BUILTIN_END_SCREEN_KITS, "follow", "end_screen"],
      [BUILTIN_QUOTE_KITS, "quote", "quote_card"],
    ] as const) {
      expect(kits.length).toBeGreaterThanOrEqual(4);
      for (const one of kits) {
        expect(one.kitKind).toBe(kitKind);
        const [item] = one.body.items as EndKitItem[];
        expect(item.role).toBe(role);
        expect((builtinEntry(item.ref)!.body.toolkit as { type: string }).type).toBe(role);
      }
    }
  });

  test("an end screen kit ends on its follow card, and the request draws it", () => {
    const start = {
      ...NO_MOTION_SETUP,
      style: { ...NO_MOTION_SETUP.style, ending: "none" as const },
    };
    const setup = withEndKit(start, kit("end-full-screen"), entryOf);
    expect(setup.style.ending).toBe("follow");
    expect(setup.style.designs?.follow).toBe("full");
    const request = motionRequest(
      "u",
      { pieces: [{ type: "follow", start: 20, duration: 4, title: "@ana" }], sounds: [] },
      setup,
      {},
    );
    expect((request.pieces as { design?: string }[])[0].design).toBe("full");
  });

  test("a quote kit adds quotes to the pieces and keeps the titles kit's designs", () => {
    const start = {
      ...NO_MOTION_SETUP,
      style: {
        ...NO_MOTION_SETUP.style,
        pieces: ["title" as const],
        designs: { title: "box" as const },
      },
    };
    const setup = withEndKit(start, kit("quotes-brand-box"), entryOf);
    expect(setup.style.pieces).toEqual(["title", "quote"]);
    expect(setup.style.designs).toEqual({ title: "box", quote: "accent" });
    expect(withEndKit(setup, kit("quotes-side-line"), entryOf).style.pieces).toEqual([
      "title",
      "quote",
    ]);
  });

  test("other kits and broken items change nothing", () => {
    expect(withEndKit(NO_MOTION_SETUP, kit("sounds-soft"), entryOf)).toBe(NO_MOTION_SETUP);
    const broken = {
      ...kit("end-pill"),
      body: { items: [{ ref: titleDesignId("quote", "big"), role: "follow" }] },
    };
    expect(withEndKit(NO_MOTION_SETUP, broken, entryOf)).toBe(NO_MOTION_SETUP);
  });

  test("kits are found by search", () => {
    expect(searchEntries(BUILTIN_END_SCREEN_KITS, { query: "youtube" })[0]?.name).toBe(
      "YouTube Ending",
    );
    expect(searchEntries(BUILTIN_QUOTE_KITS, { query: "serif" })[0]?.name).toBe("Big Serif Quotes");
  });
});
