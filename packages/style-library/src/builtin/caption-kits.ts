import {
  BUILT_IN_STYLES,
  CAPTION_SHAPES,
  type CaptionLook,
  type CaptionSetup,
  type CaptionShape,
  type CaptionStyle,
} from "@takewon/automation-core";

import { builtinId } from "../ids";
import type { StyleEntry } from "../types";

/**
 * Caption kits. A caption kit says which caption style each shape of video gets (tall,
 * wide, square), the same choice a team makes in Settings > Captions, kept as one library
 * entry a brand kit can point at. The styles hold designs only: a style that names no font
 * gets the brand's font when the video runs.
 */

/** The library id of one of Takewon's own caption styles ("Bold highlight" -> look-bold-highlight). */
export const captionStyleId = (name: string) =>
  builtinId("caption_look", `look-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`);

const STYLE_CARDS: Record<string, { summary: string; whenToUse: string; tags: string[] }> = {
  "Bold highlight": {
    summary: "Big capitals, the word being said in gold.",
    whenToUse: "Short clips people watch with the sound off.",
    tags: ["bold", "capitals", "short-form"],
  },
  Clean: {
    summary: "Plain white lines with a thin outline.",
    whenToUse: "Wide videos, interviews and anything long.",
    tags: ["plain", "subtitles", "wide"],
  },
  Karaoke: {
    summary: "Words fill in green as they are said.",
    whenToUse: "Music, lyrics and fast talkers.",
    tags: ["karaoke", "music"],
  },
  "One word": {
    summary: "One big word at a time in the middle.",
    whenToUse: "Fast, punchy clips.",
    tags: ["one word", "punchy"],
  },
  "On a box": {
    summary: "Bold words on a dark box that pop in, the word being said in yellow.",
    whenToUse: "Busy or bright footage where outlined words get lost.",
    tags: ["box", "pop", "readable"],
  },
  "Serif on a box": {
    summary: "A serif on a deep green box, the word being said brighter than the rest.",
    whenToUse: "Calm, polished talking-head videos.",
    tags: ["box", "serif", "editorial", "calm"],
  },
  "Pop words": {
    summary: "One big word at a time that pops in.",
    whenToUse: "Hooks and high-energy clips.",
    tags: ["one word", "pop", "energy"],
  },
  "Subtitle box": {
    summary: "Small plain lines on a black strip, like TV subtitles.",
    whenToUse: "Wide videos, translations and long talks.",
    tags: ["box", "subtitles", "wide", "translation"],
  },
};

function styleEntry(style: CaptionStyle): StyleEntry {
  const card = STYLE_CARDS[style.name] ?? {
    summary: "A caption style.",
    whenToUse: "Any video with captions.",
    tags: [],
  };
  return {
    id: captionStyleId(style.name),
    kind: "caption_look",
    name: style.name.replace(/\b\w/g, (letter) => letter.toUpperCase()),
    summary: card.summary,
    whenToUse: card.whenToUse,
    whenNotTo: "",
    group: "Caption styles",
    tags: ["captions", ...card.tags],
    owner: { level: "builtin" },
    preview: null,
    status: "approved",
    version: 1,
    body: { look: style.look, name: style.name },
  };
}

/** Takewon's own caption styles, as library entries. */
export const BUILTIN_CAPTION_STYLES: StyleEntry[] = BUILT_IN_STYLES.map(styleEntry);

/** One kit item per shape: the caption style that shape gets. */
export interface CaptionKitItem {
  ref: string;
  role: CaptionShape;
}

const KITS: {
  slug: string;
  name: string;
  summary: string;
  whenToUse: string;
  tags: string[];
  styles: Record<CaptionShape, string>;
}[] = [
  {
    slug: "caption-short-form",
    name: "Short-Form Punch",
    summary: "Bold highlight on tall and square clips, clean lines on wide ones.",
    whenToUse: "Most short clips cut from a longer recording.",
    tags: ["short-form", "default"],
    styles: { vertical: "Bold highlight", square: "Bold highlight", wide: "Clean" },
  },
  {
    slug: "caption-boxed",
    name: "Boxed",
    summary: "Words on a dark box that pop in, with TV-style subtitles on wide videos.",
    whenToUse: "Busy footage, bright rooms and screen recordings.",
    tags: ["box", "readable"],
    styles: { vertical: "On a box", square: "On a box", wide: "Subtitle box" },
  },
  {
    slug: "caption-editorial",
    name: "Editorial",
    summary: "A serif on a box everywhere, the word being said picked out.",
    whenToUse: "Calm, premium talking-head brands.",
    tags: ["serif", "box", "calm", "premium"],
    styles: { vertical: "Serif on a box", square: "Serif on a box", wide: "Serif on a box" },
  },
  {
    slug: "caption-high-energy",
    name: "High Energy",
    summary: "One popping word at a time on tall clips, karaoke on square, clean on wide.",
    whenToUse: "Hooks, hype clips and fast talkers.",
    tags: ["energy", "pop", "one word"],
    styles: { vertical: "Pop words", square: "Karaoke", wide: "Clean" },
  },
  {
    slug: "caption-subtitles",
    name: "Subtitles",
    summary: "Plain, small lines on every shape.",
    whenToUse: "Long videos, translations and anything where captions should stay quiet.",
    tags: ["subtitles", "quiet", "translation"],
    styles: { vertical: "Clean", square: "Clean", wide: "Subtitle box" },
  },
  {
    slug: "caption-creator",
    name: "Creator Punch",
    summary:
      "Heavy lime-on-black capitals that pop in on tall and square clips, newsroom lines on wide.",
    whenToUse: "Creator-style hooks, tips and reactions.",
    tags: ["creator", "pop", "short-form"],
    styles: { vertical: "Lime Punch", square: "Lime Punch", wide: "Newsroom" },
  },
  {
    slug: "caption-premium",
    name: "Premium Quiet",
    summary: "Soft lowercase lines everywhere, small serif capitals on wide videos.",
    whenToUse: "Brand films, interviews and calm, premium talking-head videos.",
    tags: ["premium", "quiet", "calm"],
    styles: { vertical: "Quiet", square: "Quiet", wide: "Arthouse" },
  },
  {
    slug: "caption-music",
    name: "Music",
    summary:
      "One word on the beat on tall clips, lyric lines that fill as they are sung elsewhere.",
    whenToUse: "Music videos, lyric clips and edits cut to a beat.",
    tags: ["music", "lyrics", "karaoke"],
    styles: { vertical: "Downbeat", square: "Lyric Wipe", wide: "Lyric Wipe" },
  },
];

/** Takewon's own caption kits. */
export const BUILTIN_CAPTION_KITS: StyleEntry[] = KITS.map((kit) => ({
  id: builtinId("kit", kit.slug),
  kind: "kit",
  kitKind: "caption",
  name: kit.name,
  summary: kit.summary,
  whenToUse: kit.whenToUse,
  whenNotTo: "",
  group: "Caption kits",
  tags: ["captions", "kit", ...kit.tags],
  owner: { level: "builtin" },
  preview: null,
  status: "approved",
  version: 1,
  body: {
    items: CAPTION_SHAPES.map(({ shape }): CaptionKitItem => ({
      ref: captionStyleId(kit.styles[shape]),
      role: shape,
    })),
  },
}));

/**
 * A team's caption setup with a caption kit applied: each shape the kit names gets that
 * style, the kit's styles are added under their own names (so a run can find them), and the
 * team's word fixes stay. `entryOf` finds a library entry by id (built-in or saved); an
 * item it cannot find, or one that is not a caption style, is skipped.
 */
export function withCaptionKit(
  setup: CaptionSetup,
  kit: StyleEntry,
  entryOf: (id: string) => StyleEntry | null,
): CaptionSetup {
  if (kit.kind !== "kit" || kit.kitKind !== "caption") return setup;
  const items = Array.isArray(kit.body.items) ? (kit.body.items as CaptionKitItem[]) : [];
  const styles = [...setup.styles];
  const byShape = { ...setup.byShape };
  const builtIn = new Set(BUILT_IN_STYLES.map((style) => style.name.toLowerCase()));
  for (const item of items) {
    const entry = entryOf(item.ref);
    if (!entry || entry.kind !== "caption_look") continue;
    if (!CAPTION_SHAPES.some(({ shape }) => shape === item.role)) continue;
    const name = String(entry.body.name ?? entry.name);
    const look = entry.body.look as CaptionLook | undefined;
    if (!look) continue;
    const taken = (other: CaptionStyle) => other.name.toLowerCase() === name.toLowerCase();
    if (!builtIn.has(name.toLowerCase()) && !styles.some(taken)) styles.push({ name, look });
    byShape[item.role] = name;
  }
  return { ...setup, styles, byShape };
}
