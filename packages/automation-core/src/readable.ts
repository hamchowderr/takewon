import type { CaptionLook } from "./captions";
import { contrast, luminance, normalizeColor } from "./style-setup/colors";

/**
 * Whether brand and caption colours can be read, by the WCAG contrast ratio. Captions are
 * large, bold text, so they need 3:1 (WCAG 2.1 1.4.3, large text); words on a card or slide
 * background need 4.5:1. A colour that falls short gets the nearest shade of itself that
 * reads, lighter on a dark backdrop and darker on a light one.
 */

/** A dark and a bright video frame, as the backdrops captions are checked on. */
export const DARK_VIDEO = "#111111";
export const LIGHT_VIDEO = "#F2F2F2";

/** The least contrast captions (large text) and body text need. */
export const LARGE_TEXT_RATIO = 3;
export const BODY_TEXT_RATIO = 4.5;

export interface ReadProblem {
  /** The setting that is hard to read, as its key in the look or the kit's colours. */
  field: string;
  color: string;
  /** What it is read on. */
  against: string;
  message: string;
  /** The nearest shade of `color` that reads on `against`. */
  suggestion: string;
}

const hex = (n: number) =>
  Math.round(Math.max(0, Math.min(1, n)) * 255)
    .toString(16)
    .padStart(2, "0");

function toHsl(color: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r
      ? ((g - b) / d + (g < b ? 6 : 0)) / 6
      : max === g
        ? ((b - r) / d + 2) / 6
        : ((r - g) / d + 4) / 6;
  return [h, s, l];
}

function fromHsl(h: number, s: number, l: number): string {
  if (s === 0) return `#${hex(l)}${hex(l)}${hex(l)}`;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const part = (t: number) => {
    const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return `#${hex(part(h + 1 / 3))}${hex(part(h))}${hex(part(h - 1 / 3))}`;
}

/**
 * The nearest shade of a colour that reads on a backdrop at the given ratio: the same hue
 * and saturation, lighter on a dark backdrop, darker on a light one. `#RRGGBB`.
 */
export function readableShade(color: string, against: string, ratio: number): string {
  const [h, s, l] = toHsl(color);
  const lighter = luminance(against) < 0.5;
  for (let step = 0; step <= 100; step += 1) {
    const next = Math.max(0, Math.min(1, l + (lighter ? step : -step) / 100));
    const shade = fromHsl(h, s, next);
    if (contrast(shade, against) >= ratio) return shade.toUpperCase();
  }
  return lighter ? "#FFFFFF" : "#000000";
}

function check(
  field: string,
  raw: string | undefined,
  against: string,
  ratio: number,
  message: (color: string) => string,
): ReadProblem | null {
  const color = raw ? normalizeColor(raw) : null;
  const backdrop = normalizeColor(against);
  if (!color || !backdrop || contrast(color, backdrop) >= ratio) return null;
  const shown = color.toUpperCase();
  return {
    field,
    color: shown,
    against: backdrop.toUpperCase(),
    message: message(shown),
    suggestion: readableShade(color, backdrop, ratio),
  };
}

/**
 * What in a caption look is hard to read. On a box, the words are read on the box. Without
 * one they are read on the video: on a dark frame always, and on a bright one too when no
 * outline is drawn round the letters.
 */
export function captionProblems(look: CaptionLook): ReadProblem[] {
  const parts = [
    { field: "word_color", color: look.word_color, words: "The word being said" },
    { field: "line_color", color: look.line_color, words: "The caption words" },
  ];
  const problems: (ReadProblem | null)[] = [];
  for (const { field, color, words } of parts) {
    if (look.box) {
      problems.push(
        check(
          field,
          color,
          look.box_color ?? "#000000",
          LARGE_TEXT_RATIO,
          (shown) => `${words} (${shown}) is hard to read on the box.`,
        ),
      );
      continue;
    }
    problems.push(
      check(
        field,
        color,
        DARK_VIDEO,
        LARGE_TEXT_RATIO,
        (shown) => `${words} (${shown}) disappears on dark video.`,
      ),
    );
    const outlined = (look.outline_width ?? 0) > 0 && Boolean(look.outline_color);
    if (!outlined) {
      problems.push(
        check(
          field,
          color,
          LIGHT_VIDEO,
          LARGE_TEXT_RATIO,
          (shown) => `${words} (${shown}) disappears on bright video, with no outline.`,
        ),
      );
    }
  }
  return problems.filter((problem): problem is ReadProblem => problem !== null);
}

/**
 * What in a brand kit's colours is hard to read: the main and accent colours as the word
 * being said in captions (on dark video), the text colour on the background colour, and the
 * main colour as titles on the background colour.
 */
export function kitColorProblems(colors: {
  primary?: string;
  accent?: string;
  background?: string;
  text?: string;
}): ReadProblem[] {
  const highlight = (name: string) => (shown: string) =>
    `As the word being said in captions, the ${name} (${shown}) disappears on dark video.`;
  return [
    check("primary", colors.primary, DARK_VIDEO, LARGE_TEXT_RATIO, highlight("main colour")),
    check("accent", colors.accent, DARK_VIDEO, LARGE_TEXT_RATIO, highlight("accent colour")),
    colors.background
      ? check(
          "text",
          colors.text,
          colors.background,
          BODY_TEXT_RATIO,
          (shown) => `The text colour (${shown}) is hard to read on the background colour.`,
        )
      : null,
    colors.background
      ? check(
          "primary",
          colors.primary,
          colors.background,
          LARGE_TEXT_RATIO,
          (shown) =>
            `Titles in the main colour (${shown}) are hard to read on the background colour.`,
        )
      : null,
  ].filter((problem): problem is ReadProblem => problem !== null);
}
