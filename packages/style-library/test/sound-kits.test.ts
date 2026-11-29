import { MOTION_SOUNDS, motionRequest, NO_MOTION_SETUP } from "@takewon/automation-core";
import { TOOLKIT_SOUNDS } from "@takewon/step-catalog";
import { describe, expect, test } from "vitest";

import {
  BUILTIN_MORE_SOUNDS,
  BUILTIN_SOUND_KITS,
  builtinEntry,
  type SoundKitItem,
  searchEntries,
  soundSetOfKit,
  toolkitSoundId,
  withSoundKit,
} from "../src";

const entryOf = (id: string) => builtinEntry(id);
const kit = (slug: string) => builtinEntry(`builtin:kit/${slug}`)!;

describe("sound kits", () => {
  test("every sound the toolkit has is a library entry, the extra ones with their licence", () => {
    expect(BUILTIN_MORE_SOUNDS).toHaveLength(TOOLKIT_SOUNDS.length - MOTION_SOUNDS.length);
    for (const sound of TOOLKIT_SOUNDS) {
      expect(builtinEntry(toolkitSoundId(sound))?.body.toolkit, sound).toEqual({ sound });
    }
    expect(toolkitSoundId("whoosh")).toBe("builtin:sound/whoosh");
    expect(builtinEntry(toolkitSoundId("punch-swish"))!.assets).toEqual([
      { name: "SoundKit by Soundza: punch-swish", licence: "CC0 1.0" },
    ]);
  });

  test("each kit gives a sound for all nine kinds, and the extra kits sound different", () => {
    expect(BUILTIN_SOUND_KITS.length).toBeGreaterThanOrEqual(5);
    for (const one of BUILTIN_SOUND_KITS) {
      const items = one.body.items as SoundKitItem[];
      expect(items.map((item) => item.role)).toEqual([...MOTION_SOUNDS]);
      for (const item of items) expect(builtinEntry(item.ref)?.kind, item.ref).toBe("sound");
    }
    expect(soundSetOfKit(kit("sounds-takewon"), entryOf)).toBeUndefined();
    const sets = BUILTIN_SOUND_KITS.slice(1).map((one) =>
      JSON.stringify(soundSetOfKit(one, entryOf)),
    );
    expect(new Set(sets).size).toBe(sets.length);
  });

  test("a kit puts its sounds in the Motion setup, and the motion request plays them", () => {
    const setup = withSoundKit(NO_MOTION_SETUP, kit("sounds-cinematic"), entryOf);
    expect(setup.style.soundSet?.whoosh).toBe("sliding-trailer-whoosh");
    const request = motionRequest(
      "u",
      {
        pieces: [{ type: "chapter", start: 2, duration: 2.4, title: "Part 2" }],
        sounds: [{ sound: "impact", at: 1 }],
      },
      setup,
      {},
    );
    expect(request.sounds).toEqual([{ sound: "cinematic-braam", at: 1 }]);
    expect((request.pieces as { sound?: string }[])[0].sound).toBe("sliding-trailer-whoosh");
    expect(withSoundKit(setup, kit("sounds-takewon"), entryOf).style.soundSet).toBeUndefined();
  });

  test("an item that is not a sound is skipped, and other kits change nothing", () => {
    const broken = {
      ...kit("sounds-tech"),
      body: { items: [{ ref: "builtin:kit/sounds-soft", role: "pop" }] },
    };
    expect(soundSetOfKit(broken, entryOf)).toBeUndefined();
    expect(withSoundKit(NO_MOTION_SETUP, kit("transitions-soft"), entryOf)).toBe(NO_MOTION_SETUP);
  });

  test("kits and sounds are found by search", () => {
    expect(searchEntries(BUILTIN_SOUND_KITS, { query: "glitch" })[0]?.name).toBe("Tech Sounds");
    expect(searchEntries(BUILTIN_MORE_SOUNDS, { query: "braam" }).length).toBeGreaterThanOrEqual(2);
  });
});
