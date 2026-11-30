import {
  CAPTION_LOOKS,
  type CaptionLookKind,
  LOOK_WORDS,
  MOTION_PRESETS,
  MOTION_SOUNDS,
  type MotionPreset,
  type MotionSound,
  SOUND_LABELS,
} from "@takewon/automation-core";

import { builtinId } from "../ids";
import type { StyleEntry } from "../types";
import { titleCase } from "./pieces";

const SOUND_CARDS: Record<MotionSound, { summary: string; whenToUse: string }> = {
  whoosh: { summary: "Air rushing past.", whenToUse: "Under a wipe or a fast move." },
  pop: { summary: "A short, bright pop.", whenToUse: "When something small appears." },
  impact: { summary: "A deep hit.", whenToUse: "Under a title or a big word landing." },
  ding: { summary: "A clear bell.", whenToUse: "When a number or a win shows." },
  tick: { summary: "A small click like a tick box.", whenToUse: "As list items are ticked." },
  slide: { summary: "A soft slide.", whenToUse: "When a card slides in." },
  thud: { summary: "A low, soft thud.", whenToUse: "Under a quote or a serious line." },
  click: { summary: "A dry click.", whenToUse: "For cut-out letters or a button." },
  riser: { summary: "A rising swell.", whenToUse: "Building up to a reveal or a rising graph." },
};

function soundEntry(sound: MotionSound): StyleEntry {
  const card = SOUND_CARDS[sound];
  return {
    id: builtinId("sound", sound),
    kind: "sound",
    name: SOUND_LABELS[sound],
    summary: card.summary,
    whenToUse: card.whenToUse,
    whenNotTo: "Under speech that must be heard clearly.",
    group: "Sound effects",
    tags: ["sound", "sound effect"],
    owner: { level: "builtin" },
    preview: null,
    status: "approved",
    version: 1,
    body: { toolkit: { sound } },
  };
}

const CAPTION_CARDS: Record<CaptionLookKind, { whenToUse: string; tags: string[] }> = {
  highlight: { whenToUse: "Short clips where viewers read along.", tags: ["word colour"] },
  karaoke: { whenToUse: "Music, lyrics and fast talkers.", tags: ["word colour", "music"] },
  word_by_word: { whenToUse: "Punchy, fast short-form clips.", tags: ["one word", "punchy"] },
  underline: { whenToUse: "Calm, polished videos.", tags: ["calm", "polished"] },
  classic: { whenToUse: "Interviews, long videos and subtitles.", tags: ["plain", "subtitles"] },
};

function captionEntry(look: CaptionLookKind): StyleEntry {
  const words = LOOK_WORDS[look];
  return {
    id: builtinId("caption_look", look),
    kind: "caption_look",
    name: titleCase(words.name),
    summary: `${words.text}.`,
    whenToUse: CAPTION_CARDS[look].whenToUse,
    whenNotTo: "",
    group: "Captions",
    tags: ["captions", ...CAPTION_CARDS[look].tags],
    owner: { level: "builtin" },
    preview: null,
    status: "approved",
    version: 1,
    body: { look: { style: look } },
  };
}

function presetEntry(preset: MotionPreset): StyleEntry {
  return {
    id: builtinId("motion_preset", preset.id),
    kind: "motion_preset",
    name: preset.name,
    summary: preset.notes,
    whenToUse: `${preset.bestFor}.`,
    whenNotTo: "",
    group: preset.group,
    tags: ["motion style", preset.group.toLowerCase(), preset.style.look, preset.style.busy],
    owner: { level: "builtin" },
    preview: null,
    status: "approved",
    version: 1,
    body: {
      ...preset.style,
      pieces: preset.style.pieces.map((type) =>
        builtinId(type === "transition" ? "transition" : "piece", type),
      ),
    },
  };
}

export const BUILTIN_SOUNDS: StyleEntry[] = MOTION_SOUNDS.map(soundEntry);
export const BUILTIN_CAPTION_LOOKS: StyleEntry[] = CAPTION_LOOKS.map(captionEntry);
export const BUILTIN_MOTION_PRESETS: StyleEntry[] = MOTION_PRESETS.map(presetEntry);
