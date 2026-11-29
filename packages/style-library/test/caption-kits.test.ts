import {
  BUILT_IN_STYLES,
  CAPTION_SHAPES,
  NO_CAPTION_SETUP,
  captionLookProblem,
  findCaptionStyle,
  styleNameFor,
} from "@takewon/automation-core";
import { describe, expect, test } from "vitest";

import {
  BUILTIN_CAPTION_KITS,
  BUILTIN_CAPTION_STYLES,
  BUILTIN_MORE_CAPTION_STYLES,
  MORE_CAPTION_STYLES,
  type CaptionKitItem,
  type StyleEntry,
  builtinEntry,
  captionStyleEntry,
  captionStyleId,
  searchEntries,
  withCaptionKit,
} from "../src";

const entryOf = (id: string) => builtinEntry(id);

describe("caption styles and kits", () => {
  test("every built-in caption style is a library entry with a sound look", () => {
    expect(BUILTIN_CAPTION_STYLES).toHaveLength(BUILT_IN_STYLES.length);
    for (const style of BUILT_IN_STYLES) {
      const entry = builtinEntry(captionStyleId(style.name));
      expect(entry, style.name).not.toBeNull();
      expect(entry!.kind).toBe("caption_look");
      expect(entry!.summary).not.toBe("A caption style.");
      expect(captionLookProblem(style.look), style.name).toBeNull();
    }
  });

  test("ids read as plain slugs", () => {
    expect(captionStyleId("Bold highlight")).toBe("builtin:caption_look/look-bold-highlight");
    expect(captionStyleId("Serif on a box")).toBe("builtin:caption_look/look-serif-on-a-box");
  });

  test("every kit names a real caption style for every shape", () => {
    expect(BUILTIN_CAPTION_KITS.length).toBeGreaterThanOrEqual(5);
    for (const kit of BUILTIN_CAPTION_KITS) {
      expect(kit.kind).toBe("kit");
      expect(kit.kitKind).toBe("caption");
      const items = kit.body.items as CaptionKitItem[];
      expect(items.map((item) => item.role).sort()).toEqual(
        CAPTION_SHAPES.map(({ shape }) => shape).sort(),
      );
      for (const item of items) expect(builtinEntry(item.ref)?.kind, item.ref).toBe("caption_look");
    }
  });

  test("kits can be found by what they are for", () => {
    const found = searchEntries(BUILTIN_CAPTION_KITS, { query: "box", kitKind: "caption" });
    expect(found.map((entry) => entry.name)).toContain("Boxed");
  });

  test("a kit picks each shape's style and keeps the team's word fixes", () => {
    const kit = builtinEntry("builtin:kit/caption-boxed")!;
    const setup = withCaptionKit(
      { ...NO_CAPTION_SETUP, fixes: [{ find: "takewan", replace: "Takewon" }] },
      kit,
      entryOf,
    );
    expect(styleNameFor(setup, "vertical")).toBe("On a box");
    expect(styleNameFor(setup, "wide")).toBe("Subtitle box");
    expect(setup.fixes).toHaveLength(1);
    // Built-in styles are found by name already, so none is copied into the team's list.
    expect(setup.styles).toHaveLength(0);
    expect(findCaptionStyle(setup, "On a box")?.look.box).toBe(true);
  });

  test("a kit can point at a team's saved style", () => {
    const saved = captionStyleEntry("org1", "settings1", {
      name: "Our green",
      look: { style: "highlight", box: true, box_color: "#1F3A2E" },
    });
    const kit: StyleEntry = {
      ...BUILTIN_CAPTION_KITS[0]!,
      id: "saved:kit1",
      owner: { level: "team", organizationId: "org1" },
      body: {
        items: [
          { ref: saved.id, role: "vertical" },
          { ref: "saved:gone", role: "wide" },
        ],
      },
    };
    const setup = withCaptionKit(NO_CAPTION_SETUP, kit, (id) =>
      id === saved.id ? saved : entryOf(id),
    );
    expect(setup.byShape).toEqual({ vertical: "Our green" });
    expect(findCaptionStyle(setup, "Our green")?.look.box_color).toBe("#1F3A2E");
  });

  test("anything but a caption kit leaves the setup alone", () => {
    const other = { ...BUILTIN_CAPTION_KITS[0]!, kitKind: "titles" as const };
    expect(withCaptionKit(NO_CAPTION_SETUP, other, entryOf)).toBe(NO_CAPTION_SETUP);
  });
});

describe("more caption styles", () => {
  test("each is a sound look under its own name, findable in the library", () => {
    expect(MORE_CAPTION_STYLES).toHaveLength(39);
    const builtIn = new Set(BUILT_IN_STYLES.map((style) => style.name.toLowerCase()));
    const names = new Set<string>();
    for (const style of MORE_CAPTION_STYLES) {
      expect(captionLookProblem(style.look), style.name).toBeNull();
      expect(builtIn.has(style.name.toLowerCase()), style.name).toBe(false);
      expect(names.has(style.name.toLowerCase()), style.name).toBe(false);
      names.add(style.name.toLowerCase());
      const entry = builtinEntry(captionStyleId(style.name));
      expect(entry?.kind, style.name).toBe("caption_look");
      expect(entry!.group).toBe("More caption styles");
    }
    expect(BUILTIN_MORE_CAPTION_STYLES.map((entry) => entry.id)).toHaveLength(names.size);
  });

  test("one word at a time keeps the style's own colour", () => {
    for (const style of MORE_CAPTION_STYLES.filter((one) => one.look.style === "word_by_word")) {
      expect(style.look.word_color, style.name).toBe(style.look.line_color);
    }
  });

  test("they can be found by what they look like", () => {
    const found = searchEntries(BUILTIN_MORE_CAPTION_STYLES, { query: "serif" });
    expect(found.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(["Arthouse", "Bold Serif", "Serif Card"]),
    );
  });

  test("a kit of them adds its styles to the team, so a run can use them", () => {
    const kit = BUILTIN_CAPTION_KITS.find((one) => one.name === "Creator Punch")!;
    const setup = withCaptionKit(NO_CAPTION_SETUP, kit, entryOf);
    expect(setup.byShape).toEqual({
      vertical: "Lime Punch",
      square: "Lime Punch",
      wide: "Newsroom",
    });
    expect(setup.styles.map((style) => style.name)).toEqual(["Lime Punch", "Newsroom"]);
    expect(findCaptionStyle(setup, styleNameFor(setup, "vertical"))?.look.word_color).toBe(
      "#C8FF2E",
    );
  });
});
