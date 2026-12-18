import type { LookProposal } from "../looks";
import { getPreset } from "../motion-presets";
import { isBrandHue } from "./colors";
import {
  captionLookFor,
  motionFor,
  type Pace,
  STYLE_DEFAULTS,
  type StyleProposal,
} from "./proposal";

/**
 * # Learning a style from example videos
 *
 * A team picks up to three of its own videos. Each is studied the way Copy a Look studies
 * one (convex/style/looks.ts): a sheet of frames and the camera cuts from the toolkit, one look by
 * the model, and the caption's colours measured from the pixels. These rules turn what was
 * seen into a style board, with no AI of their own:
 * - pace: the middle shot length of the videos. Short-form edits cut every 1 to 2.5 seconds,
 *   vlogs every 4 to 8, so 2.5 seconds or less is fast and more than 6 is slow;
 * - captions: the first video that has captions gives the caption look;
 * - main colour: the first strong colour in those captions (the picked-out word, then the
 *   line, then the box), since grey, white and black are not a brand's colour;
 * - motion: punchy pictures (contrast or colour pushed up) or fast cutting pick the bold
 *   preset, slow cutting the calm one, anything else the clean one.
 */

/** One studied example: the video's name and what the study found. */
export interface StudiedExample {
  name: string;
  look: LookProposal;
}

export const MAX_EXAMPLE_VIDEOS = 3;
/** Shots this long or shorter, in seconds, make a fast edit. */
export const FAST_SHOT_SECONDS = 2.5;
/** Shots longer than this, in seconds, make a slow edit. */
export const SLOW_SHOT_SECONDS = 6;
/** A picture pushed this far (contrast or saturation, 1 leaves it) counts as punchy. */
const PUNCHY = 1.2;

function middle(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
}

/** The pace of the examples from their shot lengths; null when no cuts were found. */
export function paceOfExamples(examples: StudiedExample[]): Pace | null {
  const seconds = middle(
    examples
      .map((one) => one.look.shotSeconds)
      .filter((s): s is number => typeof s === "number" && s > 0),
  );
  if (seconds === null) return null;
  if (seconds <= FAST_SHOT_SECONDS) return "fast";
  if (seconds > SLOW_SHOT_SECONDS) return "slow";
  return "medium";
}

/** The first strong colour in the examples' captions, `#rrggbb`, or null. */
export function captionColorOf(examples: StudiedExample[]): string | null {
  for (const { look } of examples) {
    const caption = look.captions;
    if (!caption) continue;
    for (const hex of [
      caption.word_color,
      caption.line_color,
      caption.box ? caption.box_color : undefined,
    ]) {
      if (hex && /^#[0-9a-fA-F]{6}$/.test(hex) && isBrandHue(hex)) return hex.toLowerCase();
    }
  }
  return null;
}

/** The style board from studied examples, with Takewon's defaults where they say nothing. */
export function proposalFromExamples(examples: StudiedExample[]): StyleProposal {
  const sources: StyleProposal["sources"] = { fonts: "default" };
  const found = captionColorOf(examples);
  const primary = found ?? STYLE_DEFAULTS.colors.primary;
  sources.colors = found ? "videos" : "default";
  const fonts = { ...STYLE_DEFAULTS.fonts };

  const captioned = examples.find((one) => one.look.captions);
  const caption = captioned?.look.captions
    ? { ...captioned.look.captions }
    : captionLookFor("big", primary, fonts.body);
  sources.caption = captioned ? "videos" : "default";

  const pace = paceOfExamples(examples);
  const punchy = examples.some(
    ({ look }) => look.frame.contrast >= PUNCHY || look.frame.saturation >= PUNCHY,
  );
  let motion: StyleProposal["motion"];
  if (punchy || pace === "fast") motion = motionFor("bold", pace ?? "medium");
  else if (pace === "slow") motion = motionFor("calm", pace);
  else {
    const clean = getPreset(STYLE_DEFAULTS.preset)!;
    motion = { preset: clean.id, look: clean.style.look, busy: pace ? "medium" : clean.style.busy };
  }
  sources.motion = pace || punchy ? "videos" : "default";

  return {
    colors: {
      primary,
      background: STYLE_DEFAULTS.colors.background,
      text: STYLE_DEFAULTS.colors.text,
    },
    fonts,
    caption,
    motion,
    handles: {},
    avoid: [],
    sources,
  };
}
