import { TOOLKIT_SOUNDS, type ToolkitSound } from "@takewon/step-catalog";

// ---------------------------------------------------------------------------------------
// What the toolkit can draw and play

export const MOTION_PIECE_TYPES = [
  "lower_third",
  "title",
  "keyword",
  "stat",
  "chapter",
  "follow",
  "quote",
  "transition",
  "logo",
  "big_text",
  "graph",
  "doodle",
  "checklist",
  "cards",
  "wall",
  "phone",
  "orbit",
  "ransom",
  "waveform",
] as const;
export type MotionPieceType = (typeof MOTION_PIECE_TYPES)[number];

export const MOTION_SOUNDS = [
  "whoosh",
  "pop",
  "impact",
  "ding",
  "tick",
  "slide",
  "thud",
  "click",
  "riser",
] as const;
export type MotionSound = (typeof MOTION_SOUNDS)[number];

export const MOTION_LOOKS = ["bold", "clean", "editorial", "neon"] as const;
export type MotionLook = (typeof MOTION_LOOKS)[number];

export interface MotionPieceInfo {
  type: MotionPieceType;
  title: string;
  description: string;
  /** Seconds it shows for when nothing else is said. */
  seconds: number;
  /** Its own sound; null for a piece that stays quiet (a sound wave sits under speech). */
  sound: MotionSound | null;
  /** Where it sits, so two pieces in one place never show at once. */
  place: "middle" | "bottom" | "side" | "corner" | "top";
}

/** Matches the toolkit's pieces (services/v1/video/motion/pieces.py). */
export const MOTION_PIECES: MotionPieceInfo[] = [
  {
    type: "lower_third",
    title: "Name lower third",
    description: "The speaker's name and role slide in at the bottom the first time they talk.",
    seconds: 4,
    sound: "slide",
    place: "bottom",
  },
  {
    type: "title",
    title: "Title card",
    description: "A big title over the opening seconds, with a small line above it.",
    seconds: 2.8,
    sound: "impact",
    place: "middle",
  },
  {
    type: "keyword",
    title: "Keyword slam",
    description: "One word or a short phrase slams onto the screen as it is said.",
    seconds: 1.2,
    sound: "pop",
    place: "middle",
  },
  {
    type: "stat",
    title: "Stat card",
    description: "A number that is said, with what it counts. Plain numbers count up.",
    seconds: 3,
    sound: "ding",
    place: "side",
  },
  {
    type: "chapter",
    title: "Chapter card",
    description: "A band with the chapter's name wipes across as each chapter starts.",
    seconds: 2.4,
    sound: "whoosh",
    place: "middle",
  },
  {
    type: "follow",
    title: "Follow card",
    description: "Your handle and a follow button pop up near the end.",
    seconds: 4,
    sound: "pop",
    place: "bottom",
  },
  {
    type: "quote",
    title: "Quote card",
    description: "A line worth repeating, shown as a quote with who said it.",
    seconds: 4.5,
    sound: "thud",
    place: "middle",
  },
  {
    type: "transition",
    title: "Transition",
    description: "A quick wipe in your brand colour between parts.",
    seconds: 0.7,
    sound: "whoosh",
    place: "middle",
  },
  {
    type: "logo",
    title: "Logo",
    description: "Your logo in the corner, at the start or the end.",
    seconds: 3,
    sound: "ding",
    place: "corner",
  },
];

/**
 * Pieces the toolkit can draw that a style does not switch on in Settings > Motion: the
 * Add Motion Graphics step's own switches use them (big words behind the speaker), and the
 * agent can place them when asked.
 */
export const MOTION_EXTRA_PIECES: MotionPieceInfo[] = [
  {
    type: "big_text",
    title: "Big words",
    description: "Huge words across the top of the frame, best behind the speaker's head.",
    seconds: 3,
    sound: "impact",
    place: "top",
  },
  {
    type: "graph",
    title: "Rising graph",
    description: "A line that shoots up, with a tag such as 10X and labels such as months.",
    seconds: 3.5,
    sound: "riser",
    place: "top",
  },
  {
    type: "doodle",
    title: "Doodle",
    description: "A hand-drawn crown, star, heart, arrow, burst or circle, just above the head.",
    seconds: 2.5,
    sound: "pop",
    place: "top",
  },
  {
    type: "checklist",
    title: "Tick list",
    description: "Up to six lines ticked off one after another at the bottom.",
    seconds: 4,
    sound: "tick",
    place: "bottom",
  },
  {
    type: "cards",
    title: "Comment cards",
    description:
      "Up to six short lines, such as comments, popping in as white cards down the sides.",
    seconds: 3,
    sound: "pop",
    place: "side",
  },
  {
    type: "wall",
    title: "Photo wall",
    description:
      "Up to nine pictures landing one by one as a wall of tiles, best behind the speaker.",
    seconds: 3,
    sound: "pop",
    place: "middle",
  },
  {
    type: "phone",
    title: "Phone",
    description: "One picture, such as a screenshot, on a phone that slides up.",
    seconds: 3,
    sound: "slide",
    place: "side",
  },
  {
    type: "orbit",
    title: "Orbiting pictures",
    description: "Up to six pictures circling the speaker, passing behind and in front of them.",
    seconds: 3.5,
    sound: "whoosh",
    place: "middle",
  },
  {
    type: "ransom",
    title: "Cut-out letters",
    description: "A few words, such as 100%, in letters cut from paper scraps.",
    seconds: 2.5,
    sound: "click",
    place: "middle",
  },
  {
    type: "waveform",
    title: "Sound wave",
    description: "A sound wave in the brand colour across the frame, with no sound of its own.",
    seconds: 3,
    sound: null,
    place: "middle",
  },
];

export const pieceInfo = (type: MotionPieceType): MotionPieceInfo =>
  (MOTION_PIECES.find((piece) => piece.type === type) ??
    MOTION_EXTRA_PIECES.find((piece) => piece.type === type))!;

export const SOUND_LABELS: Record<MotionSound, string> = {
  whoosh: "Whoosh",
  pop: "Pop",
  impact: "Impact",
  ding: "Ding",
  tick: "Tick",
  slide: "Slide",
  thud: "Thud",
  click: "Click",
  riser: "Riser",
};

export const LOOK_LABELS: Record<MotionLook, string> = {
  bold: "Bold",
  clean: "Clean",
  editorial: "Editorial",
  neon: "Neon",
};

// ---------------------------------------------------------------------------------------
// Presets and the team's Motion settings

export const MOTION_BUSY = ["light", "medium", "busy"] as const;
export type MotionBusy = (typeof MOTION_BUSY)[number];
export const BUSY_LABELS: Record<MotionBusy, string> = {
  light: "Light",
  medium: "Medium",
  busy: "Busy",
};

export const SOUND_LEVELS = ["off", "light", "heavy"] as const;
export type SoundLevel = (typeof SOUND_LEVELS)[number];
export const SOUND_LEVEL_LABELS: Record<SoundLevel, string> = {
  off: "Off",
  light: "Light",
  heavy: "Heavy",
};

export const OPENINGS = ["title", "logo", "none"] as const;
export type MotionOpening = (typeof OPENINGS)[number];
export const OPENING_LABELS: Record<MotionOpening, string> = {
  title: "Title card",
  logo: "Logo",
  none: "Plain start",
};

export const ENDINGS = ["follow", "logo", "none"] as const;
export type MotionEnding = (typeof ENDINGS)[number];
export const ENDING_LABELS: Record<MotionEnding, string> = {
  follow: "Follow card",
  logo: "Logo",
  none: "Nothing",
};

export const PRESET_GROUPS = [
  "Bold",
  "Business",
  "Educational",
  "Entertainment",
  "Lifestyle",
  "Minimal",
  "Motivation",
  "Polished",
] as const;
export type PresetGroup = (typeof PRESET_GROUPS)[number];

/** A look a team can change after picking it. */
/**
 * Designs the toolkit draws a lower third, title, chapter, follow card, quote or logo in (its
 * motion `design`); the first of each is the toolkit's own when none is set. Layout only:
 * colour and font still come from the brand.
 */
export const TITLE_DESIGNS = {
  lower_third: ["bar", "box", "line", "pill", "news"],
  title: ["stack", "box", "outline", "underline", "frame"],
  chapter: ["band", "corner", "line"],
  follow: ["card", "dark", "pill", "full"],
  quote: ["card", "big", "accent", "line"],
  logo: ["corner", "sting", "center"],
} as const;
/** Every piece type that has designs. */
export type DesignedPieceType = keyof typeof TITLE_DESIGNS;
export type TitleDesigns = { [K in DesignedPieceType]?: (typeof TITLE_DESIGNS)[K][number] };
export const DESIGNED_PIECE_TYPES = Object.keys(TITLE_DESIGNS) as DesignedPieceType[];
/** The pieces a titles kit lays out (follow cards and quotes have kits of their own). */
export const TITLE_PIECE_TYPES = [
  "lower_third",
  "title",
  "chapter",
] as const satisfies readonly DesignedPieceType[];
export type TitlePieceType = (typeof TITLE_PIECE_TYPES)[number];

/** Only the designs each piece really has. */
export function tidyTitleDesigns(value: unknown): TitleDesigns | undefined {
  if (!value || typeof value !== "object") return undefined;
  const out: Record<string, string> = {};
  for (const type of DESIGNED_PIECE_TYPES) {
    const design = (value as Record<string, unknown>)[type];
    if ((TITLE_DESIGNS[type] as readonly string[]).includes(design as string)) {
      out[type] = design as string;
    }
  }
  return Object.keys(out).length ? (out as TitleDesigns) : undefined;
}

/**
 * A sound kit's swaps: for each of the nine sounds styles use, the toolkit sound played
 * instead. Left out, a sound plays as it is.
 */
export type SoundSet = Partial<Record<MotionSound, ToolkitSound>>;

/** Only swaps from one of the nine to a sound the toolkit has. */
export function tidySoundSet(value: unknown): SoundSet | undefined {
  if (!value || typeof value !== "object") return undefined;
  const out: SoundSet = {};
  for (const sound of MOTION_SOUNDS) {
    const swap = (value as Record<string, unknown>)[sound];
    if (TOOLKIT_SOUNDS.includes(swap as ToolkitSound) && swap !== sound) {
      out[sound] = swap as ToolkitSound;
    }
  }
  return Object.keys(out).length ? out : undefined;
}
