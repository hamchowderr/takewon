import {
  MOTION_EXTRA_PIECES,
  MOTION_PIECES,
  MOTION_PRESETS,
  ZOOM_STYLES,
} from "@takewon/automation-core";
import { THUMBNAIL_KITS, TOOLKIT_SOUNDS } from "@takewon/step-catalog";
import { describe, expect, test } from "vitest";

import {
  BUILTIN_ENTRIES,
  builtinEntry,
  builtinId,
  captionStyleEntry,
  LIBRARY_TABS,
  lookEntry,
  parseId,
  searchEntries,
  STYLE_KINDS,
  savedId,
  titleCase,
} from "../src";

describe("Takewon's own entries", () => {
  test("cover every piece, camera move and motion style the toolkit has", () => {
    for (const piece of [...MOTION_PIECES, ...MOTION_EXTRA_PIECES]) {
      const kind = piece.type === "transition" ? "transition" : "piece";
      expect(builtinEntry(builtinId(kind, piece.type)), piece.type).not.toBeNull();
    }
    for (const style of ZOOM_STYLES) {
      expect(builtinEntry(builtinId("camera_move", style)), style).not.toBeNull();
    }
    for (const preset of MOTION_PRESETS) {
      expect(builtinEntry(`builtin:motion_preset/${preset.id}`), preset.id).not.toBeNull();
    }
  });

  test("have unique ids that read back as Takewon's own", () => {
    const ids = BUILTIN_ENTRIES.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of BUILTIN_ENTRIES) {
      expect(parseId(entry.id)).toEqual({
        source: "builtin",
        kind: entry.kind,
        slug: entry.id.split("/")[1],
      });
    }
  });

  test("each carry a card: a name, what it does, when to use it, and tags", () => {
    for (const entry of BUILTIN_ENTRIES) {
      expect(entry.name.length, entry.id).toBeGreaterThan(1);
      expect(entry.summary.length, entry.id).toBeGreaterThan(5);
      expect(entry.whenToUse.length, entry.id).toBeGreaterThan(5);
      expect(entry.tags.length, entry.id).toBeGreaterThan(0);
      expect(
        entry.tags.every((tag) => tag === tag.toLowerCase()),
        entry.id,
      ).toBe(true);
      expect(entry.owner).toEqual({ level: "builtin" });
      expect(entry.status).toBe("approved");
    }
  });

  test("names are Title Case", () => {
    for (const entry of BUILTIN_ENTRIES) {
      // The product name is always lowercase, even inside a Title Case name.
      const expected = titleCase(entry.name).replace(/\bTakewon\b/g, "takewon");
      expect(entry.name, entry.id).toBe(expected);
    }
  });

  test("motion styles point at their pieces by id, and every id exists", () => {
    for (const entry of BUILTIN_ENTRIES.filter((one) => one.kind === "motion_preset")) {
      const pieces = entry.body.pieces as string[];
      expect(pieces.length).toBeGreaterThan(0);
      for (const id of pieces) expect(builtinEntry(id), `${entry.id} -> ${id}`).not.toBeNull();
    }
  });

  test("pieces that need the speaker cut out say so", () => {
    expect(builtinEntry("builtin:piece/big_text")?.body.needs).toEqual(["cutout"]);
    expect(builtinEntry("builtin:camera_move/dolly")?.body.needs).toEqual(["cutout"]);
    expect(builtinEntry("builtin:camera_move/punch")?.body.needs).toBeUndefined();
  });

  test("include the thumbnail kits from the step catalog, as they are", () => {
    expect(THUMBNAIL_KITS.length).toBeGreaterThan(0);
    for (const kit of THUMBNAIL_KITS) {
      const entry = builtinEntry(kit.id);
      expect(entry, kit.id).toMatchObject({ kind: "kit", kitKind: "thumbnail", name: kit.name });
      expect(entry?.body).toEqual(kit.body);
    }
    expect(searchEntries(BUILTIN_ENTRIES, { kitKind: "thumbnail" })).toHaveLength(
      THUMBNAIL_KITS.length,
    );
  });

  test("every kind has a tab", () => {
    const tabbed = LIBRARY_TABS.flatMap((tab) => tab.kinds);
    expect([...tabbed].sort()).toEqual([...STYLE_KINDS].sort());
  });
});

describe("ids", () => {
  test("read back what they point at", () => {
    expect(parseId("builtin:piece/lower_third")).toEqual({
      source: "builtin",
      kind: "piece",
      slug: "lower_third",
    });
    expect(parseId(savedId("k17abc"))).toEqual({ source: "saved", id: "k17abc" });
  });

  test("refuse anything else", () => {
    expect(parseId("builtin:nonsense/x")).toBeNull();
    expect(parseId("bold-hook")).toBeNull();
    expect(parseId("saved:")).toBeNull();
    expect(parseId("builtin:piece/../x")).toBeNull();
  });
});

describe("search", () => {
  test("finds by name, tag and what it is for, best match first", () => {
    const found = searchEntries(BUILTIN_ENTRIES, { query: "numbers" });
    expect(found[0]?.id).toBe("builtin:piece/stat");
    expect(searchEntries(BUILTIN_ENTRIES, { query: "lower third" })[0]?.id).toBe(
      "builtin:piece/lower_third",
    );
  });

  test("needs every word to match", () => {
    expect(searchEntries(BUILTIN_ENTRIES, { query: "stat zzzz" })).toEqual([]);
  });

  test("filters by kind and owner, and keeps drafts out unless asked", () => {
    const sounds = searchEntries(BUILTIN_ENTRIES, { kind: "sound" });
    expect(sounds.length).toBe(TOOLKIT_SOUNDS.length);
    expect(sounds.every((entry) => entry.kind === "sound")).toBe(true);
    expect(searchEntries(BUILTIN_ENTRIES, { level: "team" })).toEqual([]);

    const draft = { ...BUILTIN_ENTRIES[0]!, id: "saved:d1", status: "draft" as const };
    expect(searchEntries([draft], {})).toEqual([]);
    expect(searchEntries([draft], { drafts: true })).toEqual([draft]);
  });
});

describe("things a team saved before", () => {
  test("a saved look shows as a team look", () => {
    const entry = lookEntry({
      _id: "l1",
      organizationId: "org1",
      name: "Cafe Warm",
      notes: "Warm and punchy.",
      frame: { shape: "vertical", fill: "blur" },
      captionStyle: "Cafe",
      at: 1,
    });
    expect(entry).toMatchObject({
      id: "saved:l1",
      kind: "grade",
      name: "Cafe Warm",
      owner: { level: "team", organizationId: "org1" },
      body: { captionStyle: "Cafe" },
    });
    expect(parseId(entry.id)).toEqual({ source: "saved", id: "l1" });
  });

  test("a saved caption style gets an id that reads back, whatever its name", () => {
    const entry = captionStyleEntry("org1", "s1", {
      name: "Big & Bold / v2",
      look: { style: "highlight" },
    });
    expect(entry.kind).toBe("caption_look");
    expect(parseId(entry.id)?.source).toBe("saved");
  });
});
