import type { ART_FILLS, WAVE_PLACES, WAVE_SIZES, WAVE_STYLES } from "@takewon/step-catalog";

import { builtinId } from "../ids";
import type { StyleEntry } from "../types";

/**
 * Audiogram kits. An audiogram turns a song or episode into a video: the cover art for the
 * whole length with a moving sound wave on it. Each kit is a set of settings for the Audio
 * With Cover Art step (frame shape and how the wave is drawn); the wave colour and the
 * picture, until cover art is picked, come from the brand kit when the video runs.
 */

export const AUDIOGRAM_STEP = "recipe-cover-art-video";

/** The settings an audiogram kit gives the Audio With Cover Art step. */
export interface AudiogramSettings {
  width: number;
  height: number;
  waveform: true;
  fill: (typeof ART_FILLS)[number];
  wave_style: (typeof WAVE_STYLES)[number];
  wave_place: (typeof WAVE_PLACES)[number];
  wave_size: (typeof WAVE_SIZES)[number];
}

/** One kit item: the audiogram, with the kit's settings. */
export interface AudiogramKitItem {
  ref: string;
  role: "audiogram";
  settings: AudiogramSettings;
}

export const AUDIOGRAM_ID = builtinId("piece", "audiogram");

/** The audiogram as a library entry, so kits can point at it. */
export const BUILTIN_AUDIOGRAM: StyleEntry = {
  id: AUDIOGRAM_ID,
  kind: "piece",
  name: "Audiogram",
  summary: "Cover art for the whole length of a song or episode, with a moving sound wave.",
  whenToUse: "Sharing podcast episodes, songs and voice notes where there is no video.",
  whenNotTo: "Anything filmed; show the speaker instead.",
  group: "Audiograms",
  tags: ["audiogram", "podcast", "waveform", "audio"],
  owner: { level: "builtin" },
  preview: null,
  status: "approved",
  version: 1,
  body: { step: AUDIOGRAM_STEP, place: "full", inputs: [] },
};

const KITS: {
  slug: string;
  name: string;
  summary: string;
  whenToUse: string;
  tags: string[];
  settings: Omit<AudiogramSettings, "waveform" | "fill">;
}[] = [
  {
    slug: "audiogram-podcast-square",
    name: "Podcast Square",
    summary: "A square frame with a full wave along the bottom of the cover art.",
    whenToUse: "Podcast clips for Instagram, LinkedIn and X feeds.",
    tags: ["square", "podcast", "feed"],
    settings: {
      width: 1080,
      height: 1080,
      wave_style: "filled",
      wave_place: "bottom",
      wave_size: "medium",
    },
  },
  {
    slug: "audiogram-vertical",
    name: "Vertical Audiogram",
    summary: "A tall frame with big peaks across the middle.",
    whenToUse: "Reels, Shorts and TikTok from a podcast or song.",
    tags: ["vertical", "short-form", "reels"],
    settings: {
      width: 1080,
      height: 1920,
      wave_style: "peaks",
      wave_place: "middle",
      wave_size: "large",
    },
  },
  {
    slug: "audiogram-wide-episode",
    name: "Wide Episode",
    summary: "A wide frame with a thin line wave low on the cover art.",
    whenToUse: "Full episodes on YouTube.",
    tags: ["wide", "youtube", "episode"],
    settings: {
      width: 1920,
      height: 1080,
      wave_style: "line",
      wave_place: "bottom",
      wave_size: "small",
    },
  },
  {
    slug: "audiogram-music-dots",
    name: "Music Dots",
    summary: "A square frame with a wave of dots across the middle.",
    whenToUse: "Songs, beats and teasers for a release.",
    tags: ["music", "dots", "square"],
    settings: {
      width: 1080,
      height: 1080,
      wave_style: "dots",
      wave_place: "middle",
      wave_size: "medium",
    },
  },
];

/** Takewon's own audiogram kits. */
export const BUILTIN_AUDIOGRAM_KITS: StyleEntry[] = KITS.map((kit) => ({
  id: builtinId("kit", kit.slug),
  kind: "kit",
  kitKind: "audiogram",
  name: kit.name,
  summary: kit.summary,
  whenToUse: kit.whenToUse,
  whenNotTo: "",
  group: "Audiogram kits",
  tags: ["audiogram", "waveform", "kit", ...kit.tags],
  owner: { level: "builtin" },
  preview: null,
  status: "approved",
  version: 1,
  body: {
    items: [
      {
        ref: AUDIOGRAM_ID,
        role: "audiogram",
        settings: { ...kit.settings, waveform: true, fill: "blur" },
      } satisfies AudiogramKitItem,
    ],
  },
}));

/** The Audio With Cover Art step's settings from an audiogram kit, or null when it is not one. */
export function audiogramSettingsFromKit(
  kit: StyleEntry,
  entryOf: (id: string) => StyleEntry | null,
): { step: string; settings: AudiogramSettings } | null {
  if (kit.kind !== "kit" || kit.kitKind !== "audiogram") return null;
  const items = Array.isArray(kit.body.items) ? (kit.body.items as AudiogramKitItem[]) : [];
  const item = items.find((one) => one.role === "audiogram");
  if (!item || entryOf(item.ref)?.body.step !== AUDIOGRAM_STEP) return null;
  return { step: AUDIOGRAM_STEP, settings: { ...item.settings } };
}
