import {
  MOTION_SOUNDS,
  type MotionSetup,
  type MotionSound,
  SOUND_LABELS,
  type SoundSet,
  tidySoundSet,
} from "@takewon/automation-core";
import { TOOLKIT_SOUNDS, type ToolkitSound } from "@takewon/step-catalog";

import { builtinId } from "../ids";
import type { StyleEntry } from "../types";

/**
 * Sound kits. Every motion style plays the same nine kinds of sound (a whoosh under a
 * wipe, a pop when something small appears, an impact under a big word...). A sound kit
 * says which sound plays for each, so a brand's videos all sound alike. The extra sounds
 * are SoundKit's (by Soundza, CC0), which come with their hit points: the toolkit starts
 * each one early so its hit lands on the moment.
 */

/** The toolkit's extra sounds, with what each is like, for the library card. */
const MORE_SOUNDS: Record<Exclude<ToolkitSound, MotionSound>, { name: string; tags: string[] }> = {
  "accelerating-cinematic-riser": { name: "Accelerating Riser", tags: ["riser", "cinematic"] },
  "aggressive-braam": { name: "Hard Braam", tags: ["impact", "cinematic", "loud"] },
  "airy-shimmer-riser": { name: "Shimmer Riser", tags: ["riser", "soft"] },
  "bamboo-swoosh-3": { name: "Bamboo Swoosh", tags: ["whoosh", "light"] },
  "bright-notification-chime": { name: "Bright Chime", tags: ["ding", "chime"] },
  "bubble-pop-ui-tap": { name: "Bubble Tap", tags: ["pop", "playful"] },
  "camera-shutter-snap": { name: "Shutter Snap", tags: ["click", "camera"] },
  "cinematic-braam": { name: "Cinematic Braam", tags: ["impact", "cinematic"] },
  "cinematic-tension-riser": { name: "Tension Riser", tags: ["riser", "cinematic"] },
  "clean-mouth-pop": { name: "Clean Pop", tags: ["pop", "soft"] },
  "cute-ui-confirm": { name: "Cute Confirm", tags: ["ding", "playful"] },
  "deep-bass-thump": { name: "Bass Thump", tags: ["thud", "deep"] },
  "digital-click": { name: "Digital Click", tags: ["tick", "tech"] },
  "digital-glitch-hit": { name: "Glitch Hit", tags: ["thud", "tech", "glitch"] },
  "drop-1": { name: "Water Drop", tags: ["tick", "playful"] },
  "fast-ascend-riser": { name: "Quick Rise", tags: ["riser", "short"] },
  "fast-cloth-swish": { name: "Cloth Swish", tags: ["slide", "soft"] },
  "fast-cloth-whoosh": { name: "Cloth Whoosh", tags: ["slide", "quick"] },
  "filtered-sci-fi-riser": { name: "Sci-Fi Riser", tags: ["riser", "tech"] },
  "glass-ding": { name: "Glass Ding", tags: ["ding", "clean"] },
  "glitchy-digital-hit": { name: "Digital Hit", tags: ["impact", "tech", "glitch"] },
  "glitchy-robotic-whoosh": { name: "Robot Whoosh", tags: ["whoosh", "tech", "glitch"] },
  "hit-4": { name: "Short Hit", tags: ["impact", "punchy"] },
  "light-rope-whoosh": { name: "Rope Whoosh", tags: ["whoosh", "soft"] },
  "low-bubble-pop": { name: "Low Bubble", tags: ["thud", "playful"] },
  "mouse-click-crisp": { name: "Crisp Click", tags: ["click", "punchy"] },
  "muffled-sub-drop": { name: "Sub Drop", tags: ["impact", "deep", "soft"] },
  "party-popper-pop-with-air-rush": { name: "Party Popper", tags: ["impact", "playful"] },
  "plastic-swipe-whoosh": { name: "Plastic Swipe", tags: ["slide", "playful"] },
  "punch-swish": { name: "Punch Swish", tags: ["whoosh", "punchy"] },
  "sci-fi-glitch-blip": { name: "Glitch Blip", tags: ["pop", "tech", "glitch"] },
  "sci-fi-success-chime": { name: "Sci-Fi Chime", tags: ["ding", "tech"] },
  "select-1": { name: "Select Tick", tags: ["tick", "punchy"] },
  "short-pop": { name: "Short Pop", tags: ["pop", "punchy"] },
  "sliding-trailer-whoosh": { name: "Trailer Whoosh", tags: ["whoosh", "cinematic"] },
  "soft-ui-button-click": { name: "Soft Click", tags: ["click", "soft"] },
  "soft-ui-tap": { name: "Soft Tap", tags: ["tick", "soft"] },
  "space-swoosh": { name: "Space Swoosh", tags: ["slide", "cinematic"] },
  "swipe-ui-transition": { name: "Swipe", tags: ["slide", "tech"] },
  "tick-1": { name: "Tiny Tick", tags: ["tick", "clean"] },
  "toggle-1": { name: "Toggle", tags: ["click", "playful"] },
  "ui-click": { name: "UI Click", tags: ["click", "tech"] },
  "warm-piano-bell": { name: "Piano Bell", tags: ["ding", "warm", "soft"] },
};

/** Library id of a toolkit sound: the nine keep their ids, the rest are "more-". */
export const toolkitSoundId = (sound: ToolkitSound) =>
  builtinId(
    "sound",
    (MOTION_SOUNDS as readonly string[]).includes(sound) ? sound : `more-${sound}`,
  );

/** The extra sounds, as library entries. */
export const BUILTIN_MORE_SOUNDS: StyleEntry[] = TOOLKIT_SOUNDS.filter(
  (sound): sound is Exclude<ToolkitSound, MotionSound> =>
    !(MOTION_SOUNDS as readonly string[]).includes(sound),
).map((sound) => {
  const card = MORE_SOUNDS[sound];
  return {
    id: toolkitSoundId(sound),
    kind: "sound",
    name: card.name,
    summary: `A ${card.tags[0]} sound from SoundKit, timed so its hit lands on the moment.`,
    whenToUse: `In a sound kit, as its ${SOUND_LABELS[card.tags[0] as MotionSound]?.toLowerCase() ?? card.tags[0]}.`,
    whenNotTo: "Under speech that must be heard clearly.",
    group: "More sounds",
    tags: ["sound", "sound effect", ...card.tags],
    owner: { level: "builtin" },
    preview: null,
    status: "approved",
    version: 1,
    body: { toolkit: { sound } },
    assets: [{ name: `SoundKit by Soundza: ${sound}`, licence: "CC0 1.0" }],
  };
});

/** One kit item: the sound that plays for one of the nine kinds. */
export interface SoundKitItem {
  ref: string;
  role: MotionSound;
}

const KITS: {
  slug: string;
  name: string;
  summary: string;
  whenToUse: string;
  tags: string[];
  sounds: Record<MotionSound, ToolkitSound>;
}[] = [
  {
    slug: "sounds-takewon",
    name: "Takewon Sounds",
    summary: "The sounds every motion style plays when no kit is picked.",
    whenToUse: "Any video; a safe, neutral set.",
    tags: ["default", "neutral"],
    sounds: Object.fromEntries(MOTION_SOUNDS.map((sound) => [sound, sound])) as Record<
      MotionSound,
      ToolkitSound
    >,
  },
  {
    slug: "sounds-cinematic",
    name: "Cinematic Sounds",
    summary: "Trailer whooshes, deep braams and slow risers.",
    whenToUse: "Trailers, launches, stories and dramatic edits.",
    tags: ["cinematic", "trailer", "dramatic"],
    sounds: {
      whoosh: "sliding-trailer-whoosh",
      pop: "hit-4",
      impact: "cinematic-braam",
      ding: "glass-ding",
      tick: "tick-1",
      slide: "space-swoosh",
      thud: "deep-bass-thump",
      click: "camera-shutter-snap",
      riser: "cinematic-tension-riser",
    },
  },
  {
    slug: "sounds-playful",
    name: "Playful Sounds",
    summary: "Bubbles, party poppers, cute chimes and light swooshes.",
    whenToUse: "Kids, food, lifestyle and fun brands.",
    tags: ["playful", "fun", "cute"],
    sounds: {
      whoosh: "bamboo-swoosh-3",
      pop: "bubble-pop-ui-tap",
      impact: "party-popper-pop-with-air-rush",
      ding: "cute-ui-confirm",
      tick: "drop-1",
      slide: "plastic-swipe-whoosh",
      thud: "low-bubble-pop",
      click: "toggle-1",
      riser: "fast-ascend-riser",
    },
  },
  {
    slug: "sounds-tech",
    name: "Tech Sounds",
    summary: "Glitches, digital clicks and sci-fi chimes.",
    whenToUse: "Software, AI, gaming and product demos.",
    tags: ["tech", "digital", "glitch"],
    sounds: {
      whoosh: "glitchy-robotic-whoosh",
      pop: "sci-fi-glitch-blip",
      impact: "glitchy-digital-hit",
      ding: "sci-fi-success-chime",
      tick: "digital-click",
      slide: "swipe-ui-transition",
      thud: "digital-glitch-hit",
      click: "ui-click",
      riser: "filtered-sci-fi-riser",
    },
  },
  {
    slug: "sounds-soft",
    name: "Soft Sounds",
    summary: "Gentle swishes, soft taps, a piano bell and a low sub drop.",
    whenToUse: "Wellness, beauty, courses and calm talking-head videos.",
    tags: ["soft", "calm", "gentle"],
    sounds: {
      whoosh: "light-rope-whoosh",
      pop: "clean-mouth-pop",
      impact: "muffled-sub-drop",
      ding: "warm-piano-bell",
      tick: "soft-ui-tap",
      slide: "fast-cloth-swish",
      thud: "deep-bass-thump",
      click: "soft-ui-button-click",
      riser: "airy-shimmer-riser",
    },
  },
  {
    slug: "sounds-punchy",
    name: "Punchy Sounds",
    summary: "Short swishes, hard hits and crisp clicks that keep the pace up.",
    whenToUse: "Short-form clips, hype edits and fast talkers.",
    tags: ["punchy", "short-form", "energy"],
    sounds: {
      whoosh: "punch-swish",
      pop: "short-pop",
      impact: "aggressive-braam",
      ding: "bright-notification-chime",
      tick: "select-1",
      slide: "fast-cloth-whoosh",
      thud: "hit-4",
      click: "mouse-click-crisp",
      riser: "accelerating-cinematic-riser",
    },
  },
];

/** Takewon's own sound kits. */
export const BUILTIN_SOUND_KITS: StyleEntry[] = KITS.map((kit) => ({
  id: builtinId("kit", kit.slug),
  kind: "kit",
  kitKind: "sound",
  name: kit.name,
  summary: kit.summary,
  whenToUse: kit.whenToUse,
  whenNotTo: "",
  group: "Sound kits",
  tags: ["sounds", "sound effects", "kit", ...kit.tags],
  owner: { level: "builtin" },
  preview: null,
  status: "approved",
  version: 1,
  body: {
    items: MOTION_SOUNDS.map((role): SoundKitItem => ({
      ref: toolkitSoundId(kit.sounds[role]),
      role,
    })),
  },
}));

/** The swaps a sound kit makes, read from its items; an item it cannot use is skipped. */
export function soundSetOfKit(
  kit: StyleEntry,
  entryOf: (id: string) => StyleEntry | null,
): SoundSet | undefined {
  if (kit.kind !== "kit" || kit.kitKind !== "sound") return undefined;
  const items = Array.isArray(kit.body.items) ? (kit.body.items as SoundKitItem[]) : [];
  const swaps: Record<string, unknown> = {};
  for (const item of items) {
    const entry = entryOf(item.ref);
    if (entry?.kind !== "sound") continue;
    swaps[item.role] = (entry.body.toolkit as { sound?: string } | undefined)?.sound;
  }
  return tidySoundSet(swaps);
}

/** A team's Motion setup with a sound kit applied (the Takewon set clears any swaps). */
export function withSoundKit(
  setup: MotionSetup,
  kit: StyleEntry,
  entryOf: (id: string) => StyleEntry | null,
): MotionSetup {
  if (kit.kind !== "kit" || kit.kitKind !== "sound") return setup;
  const style = { ...setup.style };
  delete style.soundSet;
  const soundSet = soundSetOfKit(kit, entryOf);
  return { ...setup, style: { ...style, ...(soundSet ? { soundSet } : {}) } };
}
