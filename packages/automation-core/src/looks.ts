import {
  type FrameLook,
  frameLookOf,
  LOOK_FILLS,
  type LookFill,
  type LookShape,
  SHEET_FRAMES,
  sheetFrameTime,
} from "@takewon/step-catalog";

import {
  CAPTION_LOOKS,
  type CaptionLook,
  type CaptionLookKind,
  captionLookProblem,
  SHAPE_HEIGHT,
} from "./captions";
import { getPreset } from "./motion-presets";

/**
 * # Saved looks
 *
 * A team copies the look of a video it likes once: the toolkit takes a sheet of six
 * frames from it and finds its camera cuts, and the model looks at the sheet one time and
 * says how the picture is filled, how the colour is graded and how the captions look. All
 * of that is kept as a saved look, which the Match A Saved Look step then puts any video
 * into with plain FFmpeg, never asking the model again.
 */

/** What the dashboard knows of the sample before the model looks at it. */
export interface LookFacts {
  width: number;
  height: number;
  /** In seconds. */
  duration: number;
  /** How long a shot lasts on average, from the camera cuts; null when not known. */
  shotSeconds: number | null;
}

/** What studying a sample found, before it is named and saved. */
export interface LookProposal {
  frame: FrameLook;
  /** The captions burned into the sample, as a caption style; null when it has none. */
  captions: CaptionLook | null;
  shotSeconds: number | null;
  /** One or two sentences on the look, from the model, for the team to read. */
  notes: string;
  /**
   * Where a caption sits on one frame of the sample, from the model, so the toolkit can
   * measure its exact colours there before the look is shown. Left out when not known.
   */
  captionSpot?: CaptionSpot;
  /** How the sample's edit plays, to copy it as an edit style. Left out by older studies. */
  plays?: PlayLook;
}

/** How an edit plays: its graphics, B-Roll and sound, as the model saw and heard it. */
export interface PlayLook {
  graphics: "none" | "few" | "many";
  /** The closest motion style's id, or null. */
  graphicsStyle: string | null;
  behind: boolean;
  punchIns: boolean;
  broll: "none" | "some" | "lots";
  brollLook: "full" | "window";
  /** null when only pictures were seen. */
  music: boolean | null;
  sounds: "none" | "light" | "heavy" | null;
}

/** A spot on one frame: seconds into the sample, and a box as [top, left, bottom, right] in thousandths. */
export interface CaptionSpot {
  at: number;
  box: [number, number, number, number];
}

/**
 * Fonts the toolkit ships, by the kind of letter a model can tell apart. A named font the
 * toolkit has is used as it is; otherwise the kind picks one, and a sans picks none (the
 * brand font, or the toolkit's own).
 */
export const CAPTION_FONTS = [
  "Libre Baskerville",
  "Playfair Display",
  "Roboto",
  "Oswald",
  "Nunito",
  "The Bold Font",
  "Luckiest Guy",
  "Permanent Marker",
  "Pacifico",
] as const;
const FONT_FOR_KIND: Record<string, string | undefined> = {
  serif: "Libre Baskerville",
  condensed: "Oswald",
  rounded: "Nunito",
  handwritten: "Permanent Marker",
  display: "Luckiest Guy",
};

function fontOf(name: unknown, kind: unknown): string | undefined {
  if (typeof name === "string") {
    const found = CAPTION_FONTS.find((font) => font.toLowerCase() === name.trim().toLowerCase());
    if (found) return found;
  }
  return typeof kind === "string" ? FONT_FOR_KIND[kind.trim().toLowerCase()] : undefined;
}

export const MAX_LOOKS = 30;
export const MAX_LOOK_NAME = 60;

/** Vertical, wide or square, from the sample's picture size. */
export function lookShapeOf(width: number, height: number): LookShape {
  if (!(width > 0) || !(height > 0)) return "vertical";
  const ratio = width / height;
  return ratio < 0.9 ? "vertical" : ratio > 1.1 ? "wide" : "square";
}

/** How long a shot lasts on average, in seconds to one place, from the cuts found. */
export function shotSecondsFrom(cuts: number[], duration: number): number | null {
  if (!(duration > 0)) return null;
  const inside = cuts.filter((cut) => cut > 0 && cut < duration);
  return Math.round((duration / (inside.length + 1)) * 10) / 10;
}

/** Caption text sizes the model picks from, as a share of the picture's height. */
const SIZES = { small: 0.028, medium: 0.04, large: 0.055 } as const;
const POSITIONS = { top: "top_center", middle: "middle_center", bottom: "bottom_center" } as const;
const HEX = /^#[0-9a-fA-F]{6}$/;

const choice = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;

const colour = (value: unknown, fallback: string) =>
  typeof value === "string" && HEX.test(value.trim()) ? value.trim().toUpperCase() : fallback;

/** The "plays" part of the model's answer, or undefined when it gave none. */
export function playLookOf(value: unknown): PlayLook | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const said = value as Record<string, unknown>;
  const graphics = choice(said.graphics, ["none", "few", "many"] as const, "none");
  const style = typeof said.graphics_style === "string" ? said.graphics_style.trim() : "";
  return {
    graphics,
    graphicsStyle: graphics !== "none" && getPreset(style) ? style : null,
    behind: said.behind === true,
    punchIns: said.punch_ins === true,
    broll: choice(said.broll, ["none", "some", "lots"] as const, "none"),
    brollLook: said.broll_look === "window" ? "window" : "full",
    music: typeof said.music === "boolean" ? said.music : null,
    sounds:
      said.sounds === null || said.sounds === undefined
        ? null
        : choice(said.sounds, ["none", "light", "heavy"] as const, "none"),
  };
}

/** The caption part of the model's answer as a caption look the toolkit takes, or null. */
function captionsOf(value: unknown, shape: LookShape): CaptionLook | null {
  if (!value || typeof value !== "object") return null;
  const said = value as Record<string, unknown>;
  const size = choice(said.size, ["small", "medium", "large"] as const, "medium");
  const words = Number(said.words_per_line);
  const look: CaptionLook = {
    style: choice<CaptionLookKind>(said.effect, CAPTION_LOOKS, "highlight"),
    font_size: Math.round(SHAPE_HEIGHT[shape] * SIZES[size]),
    bold: said.bold === true,
    all_caps: said.all_caps === true,
    max_words_per_line: Number.isFinite(words) ? Math.min(8, Math.max(1, Math.round(words))) : 4,
    position: POSITIONS[choice(said.position, ["top", "middle", "bottom"] as const, "bottom")],
    line_color: colour(said.text_color, "#FFFFFF"),
    word_color: colour(said.word_color, "#FFD400"),
    outline_color: colour(said.outline_color, "#000000"),
    outline_width: said.outline === false ? 0 : 3,
  };
  const font = fontOf(said.font_name, said.font);
  if (font) look.font_family = font;
  if (said.box === true) {
    look.box = true;
    look.box_color = colour(said.box_color, "#000000");
    look.outline_width = 0;
    delete look.outline_color;
  }
  if (said.pop === true) look.pop = true;
  // Words not yet said drawn dimmer than the one being said: a highlight in two tones.
  if (said.dimmed === true && look.style !== "word_by_word") look.style = "highlight";
  if (look.style === "classic") delete look.word_color;
  return captionLookProblem(look) ? null : look;
}

const inRange = (value: unknown, low: number, high: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= low && value <= high;

/**
 * Where the model saw a caption, as a spot on one frame of the sample. The model names a
 * time in seconds when it watched the video, or one of the six frames of the sheet when it
 * looked at that; the box is [top, left, bottom, right] in thousandths of the frame.
 */
function captionSpotOf(value: unknown, facts: LookFacts): CaptionSpot | null {
  if (!value || typeof value !== "object") return null;
  const said = value as Record<string, unknown>;
  const box = said.box_2d;
  if (!Array.isArray(box) || box.length !== 4 || !box.every((n) => inRange(n, 0, 1000))) {
    return null;
  }
  const [top, left, bottom, right] = box.map((n) => Math.round(n as number));
  if (bottom - top < 10 || right - left < 20) return null;
  let at: number | null = null;
  if (inRange(said.at, 0, facts.duration)) at = said.at;
  else if (inRange(said.frame, 1, SHEET_FRAMES) && Number.isInteger(said.frame)) {
    at = sheetFrameTime(said.frame - 1, facts.duration);
  }
  if (at === null) return null;
  return { at: Math.round(at * 100) / 100, box: [top!, left!, bottom!, right!] };
}

/**
 * The model's answer read as a look, or null when it holds no JSON object. Every number is
 * kept in range and every choice one of its own; the shape and pace come from the facts,
 * not the model, since FFmpeg knows them for certain.
 */
export function readLookAnswer(text: string, facts: LookFacts): LookProposal | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let said: Record<string, unknown>;
  try {
    said = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!said || typeof said !== "object" || Array.isArray(said)) return null;
  const shape = lookShapeOf(facts.width, facts.height);
  const frame = frameLookOf({
    ...said,
    shape,
    fill: choice<LookFill>(said.fill, LOOK_FILLS, "crop"),
  });
  const notes = typeof said.notes === "string" ? said.notes.trim().slice(0, 400) : "";
  const captions = captionsOf(said.captions, shape);
  const spot = captions ? captionSpotOf(said.captions, facts) : null;
  const plays = playLookOf(said.plays);
  return {
    frame,
    captions,
    shotSeconds: facts.shotSeconds,
    notes,
    ...(spot ? { captionSpot: spot } : {}),
    ...(plays ? { plays } : {}),
  };
}

const SHAPE_WORDS: Record<LookShape, string> = {
  vertical: "Vertical",
  wide: "Wide",
  square: "Square",
};

const FILL_WORDS: Record<LookFill, string> = {
  crop: "cut to fill the frame",
  blur: "a blurred copy behind",
  bars: "black bars",
};

/** The colour of a look in a few plain words, or "colour left as it is". */
export function gradeWords(frame: FrameLook): string {
  const words: string[] = [];
  if (frame.lut) words.push("graded with your LUT");
  if (frame.brightness >= 0.03) words.push("brighter");
  if (frame.brightness <= -0.03) words.push("darker");
  if (frame.contrast >= 1.05) words.push("punchier");
  if (frame.contrast <= 0.95) words.push("flatter");
  if (frame.saturation === 0) words.push("black and white");
  else if (frame.saturation >= 1.1) words.push("more vivid");
  else if (frame.saturation <= 0.9) words.push("muted");
  if (frame.warmth >= 0.1) words.push("warmer");
  if (frame.warmth <= -0.1) words.push("cooler");
  return words.length ? words.join(", ") : "colour left as it is";
}

/** A look in one line: "Vertical, a blurred copy behind, warmer, a new shot every 2.1s". */
export function lookSummary(look: Pick<LookProposal, "frame" | "shotSeconds">): string {
  const parts = [
    SHAPE_WORDS[look.frame.shape],
    FILL_WORDS[look.frame.fill],
    gradeWords(look.frame),
  ];
  if (look.shotSeconds) parts.push(`a new shot every ${look.shotSeconds} seconds`);
  return parts.join(", ");
}

/** A name for a look, trimmed, or a problem in plain words. */
export function lookNameProblem(name: string, taken: string[]): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Give the look a name.";
  if (trimmed.length > MAX_LOOK_NAME) return `A name is at most ${MAX_LOOK_NAME} characters.`;
  if (trimmed.startsWith("{")) return "A name cannot start with {.";
  if (taken.some((one) => one.toLowerCase() === trimmed.toLowerCase())) {
    return `There is already a look called "${trimmed}".`;
  }
  return null;
}

/** The team's saved looks, for the agent's brief, so it names one in the step. */
export function savedLooksText(
  looks: { name: string; frame: FrameLook; shotSeconds?: number | null }[],
): string | null {
  if (looks.length === 0) return null;
  return [
    'Saved looks (the Match A Saved Look step\'s "look" setting takes one of these names; blank uses the first):',
    ...looks.map(
      (look) =>
        `- ${look.name}: ${lookSummary({ frame: look.frame, shotSeconds: look.shotSeconds ?? null })}`,
    ),
  ].join("\n");
}
