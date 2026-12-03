import { BUILTIN_CAPTION_KITS, BUILTIN_CAPTION_STYLES } from "./builtin/caption-kits";
import { BUILTIN_MORE_CAPTION_STYLES } from "./builtin/caption-styles-more";
import {
  BUILTIN_END_DESIGNS,
  BUILTIN_END_SCREEN_KITS,
  BUILTIN_QUOTE_KITS,
} from "./builtin/end-screen-kits";
import { BUILTIN_LOGO_DESIGNS, BUILTIN_OPENING_KITS } from "./builtin/opening-kits";
import { BUILTIN_PROGRESS_BAR, BUILTIN_PROGRESS_KITS } from "./builtin/progress-kits";
import { BUILTIN_AUDIOGRAM, BUILTIN_AUDIOGRAM_KITS } from "./builtin/audiogram-kits";
import { BUILTIN_GRADES, BUILTIN_LOOKS_KITS } from "./builtin/looks-kits";
import { BUILTIN_MORE_SOUNDS, BUILTIN_SOUND_KITS } from "./builtin/sound-kits";
import { BUILTIN_TITLE_DESIGNS, BUILTIN_TITLES_KITS } from "./builtin/titles-kits";
import { BUILTIN_JOIN_TRANSITIONS, BUILTIN_TRANSITIONS_KITS } from "./builtin/transitions-kits";
import { BUILTIN_CAMERA_MOVES, BUILTIN_PIECES } from "./builtin/pieces";
import { BUILTIN_KITS } from "./builtin/kits";
import { BUILTIN_CAPTION_LOOKS, BUILTIN_MOTION_PRESETS, BUILTIN_SOUNDS } from "./builtin/styles";
import { BUILTIN_EDIT_STYLES } from "./builtin/edit_styles";
import { savedId } from "./ids";
import type { KitKind, OwnerLevel, StyleEntry, StyleKind } from "./types";

/** Every entry Takewon ships, in the order the page shows them. */
export const BUILTIN_ENTRIES: StyleEntry[] = [
  ...BUILTIN_PIECES,
  ...BUILTIN_TITLE_DESIGNS,
  ...BUILTIN_END_DESIGNS,
  ...BUILTIN_LOGO_DESIGNS,
  BUILTIN_PROGRESS_BAR,
  BUILTIN_AUDIOGRAM,
  ...BUILTIN_JOIN_TRANSITIONS,
  ...BUILTIN_CAMERA_MOVES,
  ...BUILTIN_MOTION_PRESETS,
  ...BUILTIN_CAPTION_LOOKS,
  ...BUILTIN_CAPTION_STYLES,
  ...BUILTIN_MORE_CAPTION_STYLES,
  ...BUILTIN_GRADES,
  ...BUILTIN_SOUNDS,
  ...BUILTIN_MORE_SOUNDS,
  ...BUILTIN_CAPTION_KITS,
  ...BUILTIN_TITLES_KITS,
  ...BUILTIN_TRANSITIONS_KITS,
  ...BUILTIN_LOOKS_KITS,
  ...BUILTIN_SOUND_KITS,
  ...BUILTIN_END_SCREEN_KITS,
  ...BUILTIN_QUOTE_KITS,
  ...BUILTIN_OPENING_KITS,
  ...BUILTIN_PROGRESS_KITS,
  ...BUILTIN_AUDIOGRAM_KITS,
  ...BUILTIN_KITS,
  ...BUILTIN_EDIT_STYLES,
];

const BY_ID = new Map(BUILTIN_ENTRIES.map((entry) => [entry.id, entry]));

/** One of Takewon's own entries, or null. */
export const builtinEntry = (id: string): StyleEntry | null => BY_ID.get(id) ?? null;

/** The page's tabs, each a group of kinds. */
export const LIBRARY_TABS: { id: string; label: string; kinds: StyleKind[] }[] = [
  { id: "motion", label: "Motion", kinds: ["piece"] },
  { id: "transitions", label: "Transitions", kinds: ["transition", "camera_move"] },
  { id: "captions", label: "Captions", kinds: ["caption_look"] },
  { id: "looks", label: "Looks", kinds: ["grade"] },
  { id: "sounds", label: "Sounds", kinds: ["sound"] },
  { id: "styles", label: "Motion Styles", kinds: ["motion_preset"] },
  { id: "edit-styles", label: "Edit Styles", kinds: ["edit_style"] },
  { id: "kits", label: "Kits", kinds: ["kit"] },
];

export const KIND_LABELS: Record<StyleKind, string> = {
  piece: "Motion graphic",
  transition: "Transition",
  camera_move: "Camera move",
  sound: "Sound effect",
  caption_look: "Caption look",
  grade: "Look",
  motion_preset: "Motion style",
  edit_style: "Edit style",
  kit: "Kit",
};

export const OWNER_LABELS: Record<OwnerLevel, string> = {
  builtin: "takewon",
  profile: "Mine",
  team: "Team",
  client: "Client",
};

export interface SearchOptions {
  query?: string;
  kind?: StyleKind;
  kitKind?: KitKind;
  level?: OwnerLevel;
  /** Drafts are left out unless asked for. */
  drafts?: boolean;
}

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9%]+/)
    .filter((word) => word.length > 1);

/**
 * Entries that match, best first. Every word of the query must appear in the entry's name,
 * tags, summary or when-to-use; a word in the name or tags counts most.
 */
export function searchEntries(entries: StyleEntry[], options: SearchOptions = {}): StyleEntry[] {
  const wanted = words(options.query ?? "");
  const scored: { entry: StyleEntry; score: number; at: number }[] = [];
  entries.forEach((entry, at) => {
    if (options.kind && entry.kind !== options.kind) return;
    if (options.kitKind && entry.kitKind !== options.kitKind) return;
    if (options.level && entry.owner.level !== options.level) return;
    if (entry.status === "draft" && !options.drafts) return;
    let score = 0;
    const strong = new Set([...words(entry.name), ...entry.tags.flatMap(words)]);
    const weak = new Set([...words(entry.summary), ...words(entry.whenToUse)]);
    for (const word of wanted) {
      const hit = (pool: Set<string>) => [...pool].some((one) => one.startsWith(word));
      if (hit(strong)) score += 3;
      else if (hit(weak)) score += 1;
      else return;
    }
    scored.push({ entry, score, at });
  });
  return scored.sort((a, b) => b.score - a.score || a.at - b.at).map((one) => one.entry);
}

// ---------------------------------------------------------------------------------------
// Things a team saved before the library existed, shown as entries as they are.

export interface SavedLook {
  _id: string;
  organizationId: string;
  name: string;
  notes: string;
  frame: { shape: string; fill: string };
  captionStyle?: string;
  shotSeconds?: number;
  at: number;
}

/** A saved look (Match A Saved Look) as an entry of kind "grade". */
export function lookEntry(look: SavedLook): StyleEntry {
  return {
    id: savedId(look._id),
    kind: "grade",
    name: look.name,
    summary: look.notes,
    whenToUse: `To make a ${look.frame.shape} video look like ${look.name}.`,
    whenNotTo: "",
    group: "Saved looks",
    tags: ["look", "grade", "colour", look.frame.shape],
    owner: { level: "team", organizationId: look.organizationId },
    preview: null,
    status: "approved",
    version: 1,
    body: {
      frame: look.frame,
      ...(look.captionStyle ? { captionStyle: look.captionStyle } : {}),
      ...(look.shotSeconds ? { shotSeconds: look.shotSeconds } : {}),
    },
  };
}

/** A caption style saved in Settings > Captions, as an entry of kind "caption_look". */
export function captionStyleEntry(
  organizationId: string,
  settingsId: string,
  style: { name: string; look: Record<string, unknown> },
): StyleEntry {
  return {
    id: savedId(`${settingsId}:caption:${encodeURIComponent(style.name).replace(/%/g, ".")}`),
    kind: "caption_look",
    name: style.name,
    summary: "Your team's saved caption style.",
    whenToUse: "Wherever the team wants its own captions.",
    whenNotTo: "",
    group: "Saved caption styles",
    tags: ["captions", "saved"],
    owner: { level: "team", organizationId },
    preview: null,
    status: "approved",
    version: 1,
    body: { look: style.look },
  };
}
