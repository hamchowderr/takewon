import { z } from "zod";
import type { StepDefinition } from "./define";
import { StepSetupError } from "./define";
import { composeParts, titleFromFileName, wrapLines } from "./editing-parts";
import { drawtextValue } from "./recipes-parts";

/**
 * Hook Title At The Start: writes each clip's own title across the top for its first few
 * seconds, on a box in the brand colour, so someone scrolling sees what the clip is about
 * before a word is said. Each clip Best Moments cut gets the title the AI gave it; any
 * other video gets the title typed here, or the name of the file that started the run.
 * One compose request, no AI. Sizes come from the video's own size, read first, so the
 * words are as readable on a tall clip as on a wide one.
 */

const { opt, VIDEO_OUT, url, number, color, font, editStep } = composeParts;

export const HOOK_TITLE_STEP = "recipe-hook-title";

/** Most letters on one line of a tall or square clip, and of a wide one. */
const LINE_TALL = 22;
const LINE_WIDE = 32;
/** At most this many lines; a longer title is cut at a word with "…". */
const MOST_LINES = 3;

// Colour names light enough to need dark words on them. Any other name gets white words.
const LIGHT_NAMES = new Set([
  "white",
  "yellow",
  "ivory",
  "beige",
  "cream",
  "lightgray",
  "lightgrey",
  "silver",
  "gold",
  "lime",
  "cyan",
  "aqua",
  "pink",
  "orange",
  "khaki",
  "wheat",
  "linen",
  "snow",
  "lavender",
]);

/** Black or white words, whichever reads better on the box colour. */
export function wordsColourOn(box: string): "black" | "white" {
  const hex = /^#([0-9A-Fa-f]{6})/.exec(box)?.[1];
  if (!hex) return LIGHT_NAMES.has(box.toLowerCase()) ? "black" : "white";
  const [r, g, b] = [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
  // Relative luminance (WCAG), with each channel made linear first.
  const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const light = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  // Black words beat white ones once the box is lighter than this.
  return light > 0.179 ? "black" : "white";
}

/**
 * A title wrapped into as few lines as fit, with those lines as even as they can be, so a
 * last line is never one lonely word ("Why picking a niche / beats chasing every / client").
 */
function balancedLines(title: string, longest: number): string[] {
  const fewest = wrapLines(title, longest);
  const words = title.replace(/\s+/g, " ").trim().split(" ");
  // A word too long for a line is split by wrapLines; keep its lines as they are.
  if (fewest.length < 2 || words.some((word) => word.length > longest)) return fewest;
  const count = fewest.length;
  // Every way to break the words into `count` lines, scored by the sum of the squares of
  // what each line leaves empty against the longest; few words, so trying them all is cheap.
  let best: string[] = fewest;
  let bestScore = Number.POSITIVE_INFINITY;
  const place = (from: number, left: number, lines: string[]) => {
    if (left === 1) {
      const all = [...lines, words.slice(from).join(" ")];
      if (all.some((line) => line.length > longest)) return;
      const widest = Math.max(...all.map((line) => line.length));
      const score = all.reduce((sum, line) => sum + (widest - line.length) ** 2, 0) + widest;
      if (score < bestScore) [best, bestScore] = [all, score];
      return;
    }
    for (let to = from + 1; to <= words.length - (left - 1); to++) {
      const line = words.slice(from, to).join(" ");
      if (line.length > longest) break;
      place(to, left - 1, [...lines, line]);
    }
  };
  if (words.length <= 40) place(0, count, []);
  return best;
}

/** A title as the lines it is shown in, cut at a word with "…" when it runs long. */
export function hookLines(title: string, longest: number): string[] {
  const lines = balancedLines(title, longest);
  if (lines.length <= MOST_LINES) return lines;
  const kept = lines.slice(0, MOST_LINES);
  const last = kept[MOST_LINES - 1];
  kept[MOST_LINES - 1] =
    last.length + 1 <= longest ? `${last}…` : `${last.replace(/\s*\S+$/, "")}…`;
  return kept;
}

/** Where the title goes: across the top, or where captions sit (with captions held back). */
export const HOOK_PLACES = ["top", "captions"] as const;
export type HookPlace = (typeof HOOK_PLACES)[number];

/**
 * Where the title's lines sit on a video of this size. About 0.55 of a font size per letter,
 * so the widest line fills about 84% of the width, never taller than a phone keeps readable
 * without covering the face; below the top of a tall clip, where the apps put their own
 * buttons and tabs.
 */
export function hookLayout(words: string, width: number, height: number, place: HookPlace = "top") {
  const tall = height >= width;
  const lines = hookLines(words, tall ? LINE_TALL : LINE_WIDE);
  const widest = Math.max(...lines.map((line) => line.length), 8);
  const size = Math.round(
    Math.min((width * 0.84) / (widest * 0.55), tall ? height * 0.042 : height * 0.075),
  );
  const pad = Math.max(4, Math.round(size * 0.28));
  const step = size + pad * 2 + Math.round(size * 0.12);
  // In the captions' place, centred where captions sit, clear of a face in the top half.
  const top =
    place === "captions"
      ? Math.round(height * (tall ? 0.78 : 0.8) - (lines.length * step) / 2)
      : Math.round(height * (tall ? 0.13 : 0.07));
  return { lines, size, pad, step, top };
}

export const hookTitleRecipes: StepDefinition[] = [
  {
    ...editStep({
      id: HOOK_TITLE_STEP,
      title: "Hook Title At The Start",
      description:
        "Writes each clip's title across the top for its first few seconds, on a box in your brand colour, so people scrolling see what the clip is about. Clips cut by Best Moments get the title the AI gave each one; other videos get the title typed here, or the name of the file that started the run. No AI.",
      primaryInput: "video_url",
      brandInputs: { box_color: "color", font: "font" },
      startInputs: { file_name: "file_name" },
      readsFirst: ["video_url"],
      blanks: {
        video_url: url("The video"),
        title: z
          .string()
          .max(200)
          .optional()
          .describe(
            "The title. Empty uses each clip's own title from Best Moments, or the name of the file that started the run",
          )
          .meta({ title: "Title" }),
        file_name: z
          .string()
          .max(500)
          .optional()
          .describe("The name of the file that started the run"),
        seconds: number("How many seconds the title shows at the start", 1, 10)
          .default(3)
          .meta({ title: "Seconds" }),
        place: z
          .enum(HOOK_PLACES)
          .default("top")
          .describe(
            "Where the title goes: across the top, or where captions sit (hold captions back for these seconds so only one shows)",
          )
          .meta({ title: "Where" }),
        box_color: color.default("white"),
        text_color: color
          .optional()
          .describe("The colour of the words. Empty picks black or white to read on the box"),
        font: font.default("The Bold Font"),
      },
      toRequest: (b, facts) => {
        const words = b.title?.trim() || titleFromFileName(b.file_name ?? "");
        if (!words) {
          throw new StepSetupError(
            "This step has no title to write. Put it after Best Moments, type a title, or start the automation with a file whose name is the title.",
          );
        }
        const video = facts.video_url;
        if (!video?.width || !video.height) {
          throw new StepSetupError(
            "The video's size could not be read, so the title cannot be fitted to it.",
          );
        }
        const { size, pad, step, top, lines } = hookLayout(
          words,
          video.width,
          video.height,
          b.place,
        );
        const wordsColour = b.text_color || wordsColourOn(b.box_color);
        const until = Math.round(b.seconds * 1000) / 1000;
        const drawn = lines.map(
          (line, index) =>
            `drawtext=font='${b.font}':text=${drawtextValue(line)}:fontsize=${size}:fontcolor=${wordsColour}` +
            `:box=1:boxcolor=${b.box_color}@0.95:boxborderw=${pad}:y_align=font` +
            `:x=(w-text_w)/2:y=${top + index * step}:enable='lt(t,${until})'`,
        );
        return {
          inputs: [{ file_url: b.video_url }],
          filters: [{ filter: `[0:v]${[...drawn, "format=yuv420p"].join(",")}[v]` }],
          outputs: [{ options: [opt("-map", "[v]"), opt("-map", "0:a?"), ...VIDEO_OUT] }],
        };
      },
    }),
    clipInputs: { title: "clip_title" },
  },
];
