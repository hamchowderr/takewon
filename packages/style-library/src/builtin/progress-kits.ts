import {
  PROGRESS_BAR_STEP,
  type PROGRESS_PLACES,
  type PROGRESS_TRACKS,
} from "@takewon/step-catalog";

import { builtinId } from "../ids";
import type { StyleEntry } from "../types";

/**
 * Progress bar kits. A progress bar fills across the video in the brand colour as it
 * plays, and can mark where each chapter starts. Each kit is a set of settings for the
 * Add A Progress Bar step; the colour always comes from the brand kit when the video runs.
 */

/** The settings a progress kit gives the Add A Progress Bar step. */
export interface ProgressSettings {
  place: (typeof PROGRESS_PLACES)[number];
  thickness: number;
  track: (typeof PROGRESS_TRACKS)[number];
}

/** One kit item: the progress bar, with the kit's settings, and whether chapters are marked. */
export interface ProgressKitItem {
  ref: string;
  role: "progress";
  settings: ProgressSettings & { chapters: boolean };
}

export const PROGRESS_BAR_ID = builtinId("piece", "progress_bar");

/** The progress bar as a library entry, so kits can point at it. */
export const BUILTIN_PROGRESS_BAR: StyleEntry = {
  id: PROGRESS_BAR_ID,
  kind: "piece",
  name: "Progress Bar",
  summary: "A bar in the brand colour that fills across the video as it plays.",
  whenToUse: "Longer videos and tutorials, so viewers can see how much is left.",
  whenNotTo: "Clips under about 15 seconds, where it only adds clutter.",
  group: "Progress bars",
  tags: ["progress", "bar", "chapters", "retention"],
  owner: { level: "builtin" },
  preview: null,
  status: "approved",
  version: 1,
  body: { step: PROGRESS_BAR_STEP, place: "bottom", inputs: [] },
};

const KITS: {
  slug: string;
  name: string;
  summary: string;
  whenToUse: string;
  tags: string[];
  settings: ProgressKitItem["settings"];
}[] = [
  {
    slug: "progress-thin",
    name: "Thin Progress Bar",
    summary: "A thin bar along the bottom on a faint track.",
    whenToUse: "Talking-head videos and tutorials that should stay calm.",
    tags: ["thin", "minimal", "bottom"],
    settings: { place: "bottom", thickness: 6, track: "faint", chapters: false },
  },
  {
    slug: "progress-bold",
    name: "Bold Progress Bar",
    summary: "A thick bar along the bottom on a dark track.",
    whenToUse: "Short-form clips with captions low in the frame that need a strong edge.",
    tags: ["bold", "thick", "short-form"],
    settings: { place: "bottom", thickness: 14, track: "dark", chapters: false },
  },
  {
    slug: "progress-top",
    name: "Top Progress Bar",
    summary: "A bar along the top with no track, like a story timer.",
    whenToUse: "Vertical videos where captions or buttons sit at the bottom.",
    tags: ["top", "story", "vertical"],
    settings: { place: "top", thickness: 8, track: "none", chapters: false },
  },
  {
    slug: "progress-chapters",
    name: "Chapter Progress Bar",
    summary: "A bar along the bottom with a small gap where each chapter starts.",
    whenToUse: "Long videos split into parts, such as courses, podcasts and explainers.",
    tags: ["chapters", "long-form", "course"],
    settings: { place: "bottom", thickness: 10, track: "faint", chapters: true },
  },
];

/** Takewon's own progress bar kits. */
export const BUILTIN_PROGRESS_KITS: StyleEntry[] = KITS.map((kit) => ({
  id: builtinId("kit", kit.slug),
  kind: "kit",
  kitKind: "progress",
  name: kit.name,
  summary: kit.summary,
  whenToUse: kit.whenToUse,
  whenNotTo: kit.settings.chapters ? "Videos with no chapters; pick another bar." : "",
  group: "Progress bar kits",
  tags: ["progress", "bar", "kit", ...kit.tags],
  owner: { level: "builtin" },
  preview: null,
  status: "approved",
  version: 1,
  body: {
    items: [
      { ref: PROGRESS_BAR_ID, role: "progress", settings: kit.settings } satisfies ProgressKitItem,
    ],
  },
}));

/** Seconds as "m:ss" for the step's chapter starts. */
const clock = (at: number) => {
  const whole = Math.max(0, Math.round(at));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

/**
 * The Add A Progress Bar step's settings from a progress kit, or null when it is not one.
 * `chapters` are where the video's chapters start, in seconds (such as its chapter cards);
 * they are marked only when the kit marks chapters.
 */
export function progressSettingsFromKit(
  kit: StyleEntry,
  entryOf: (id: string) => StyleEntry | null,
  chapters: number[] = [],
): { step: string; settings: ProgressSettings & { chapters: string } } | null {
  if (kit.kind !== "kit" || kit.kitKind !== "progress") return null;
  const items = Array.isArray(kit.body.items) ? (kit.body.items as ProgressKitItem[]) : [];
  const item = items.find((one) => one.role === "progress");
  const bar = item ? entryOf(item.ref) : null;
  if (!item || bar?.body.step !== PROGRESS_BAR_STEP) return null;
  const { chapters: marks, ...settings } = item.settings;
  return {
    step: PROGRESS_BAR_STEP,
    settings: { ...settings, chapters: marks ? chapters.map(clock).join(", ") : "" },
  };
}
