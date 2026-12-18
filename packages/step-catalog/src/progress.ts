import { z } from "zod";
import type { StepDefinition } from "./define";
import { StepSetupError } from "./define";
import { composeParts } from "./editing-parts";

/**
 * Add A Progress Bar: a bar in the brand colour that fills across the video as it plays,
 * so a viewer can see how much is left. It can sit on a faint track, and mark where each
 * chapter starts with a small gap. The video's length and size are read first, so the bar
 * reaches the end exactly on the last frame. One compose request, no AI.
 */

const { opt, VIDEO_OUT, url, whole, choice, color, rateOf, seconds, editStep } = composeParts;

export const PROGRESS_BAR_STEP = "recipe-progress-bar";
export const PROGRESS_PLACES = ["bottom", "top"] as const;
export const PROGRESS_TRACKS = ["faint", "none", "dark"] as const;

/** Track colours over the video, see-through so the picture still shows. */
const TRACK_COLOR: Record<(typeof PROGRESS_TRACKS)[number], string | null> = {
  faint: "white@0.25",
  dark: "black@0.55",
  none: null,
};

/**
 * Chapter starts typed as "0:45, 2:10, 3:30" (or plain seconds), as seconds in order.
 * Times at or past the end, and the very start, are left out: they need no mark.
 */
export function chapterStarts(typed: string, length: number): number[] {
  const out: number[] = [];
  for (const part of typed.split(/[,\s]+/)) {
    if (!part) continue;
    const pieces = part.split(":").map(Number);
    if (pieces.length > 3 || pieces.some((piece) => !Number.isFinite(piece) || piece < 0)) continue;
    const at = pieces.reduce((sum, piece) => sum * 60 + piece, 0);
    if (at > 0.2 && at < length - 0.2) out.push(at);
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

export const progressRecipes: StepDefinition[] = [
  editStep({
    id: PROGRESS_BAR_STEP,
    title: "Add A Progress Bar",
    description:
      "A bar in your brand colour that fills across the video as it plays, so viewers see how much is left. It can sit on a faint track and mark where each chapter starts. No AI.",
    primaryInput: "video_url",
    brandInputs: { bar_color: "color" },
    readsFirst: ["video_url"],
    blanks: {
      video_url: url("The video"),
      bar_color: color.default("white"),
      place: choice(PROGRESS_PLACES, "Where the bar sits")
        .default("bottom")
        .meta({ title: "Place" }),
      thickness: whole("How thick the bar is, as a share of the height in thousandths", 3, 40)
        .default(8)
        .meta({ title: "Thickness" }),
      track: choice(PROGRESS_TRACKS, "What the bar fills along")
        .default("faint")
        .meta({ title: "Track" }),
      chapters: z
        .string()
        .max(400)
        .regex(/^[0-9:.,\s]*$/)
        .default("")
        .describe("Where each chapter starts, such as 0:45, 2:10. Leave empty for none")
        .meta({ title: "Chapter starts" }),
    },
    toRequest: (b, facts) => {
      const video = facts.video_url;
      if (!video?.duration || !video.width || !video.height) {
        throw new StepSetupError(
          "The video's length and size could not be read, so the bar cannot be fitted to it.",
        );
      }
      const width = video.width;
      const length = video.duration;
      // At least 4 pixels, always even, so the bar shows on small videos too.
      const tall = Math.max(4, Math.round((video.height * b.thickness) / 1000 / 2) * 2);
      const y = b.place === "top" ? "0" : `${video.height - tall}`;
      const chain: string[] = [];
      let last = "[0:v]";
      const track = TRACK_COLOR[b.track];
      if (track) {
        chain.push(`${last}drawbox=x=0:y=${y}:w=iw:h=${tall}:color=${track}:t=fill[tracked]`);
        last = "[tracked]";
      }
      chain.push(
        `color=c=${b.bar_color}:s=${width}x${tall}:r=${rateOf(video)}:d=${seconds(length)}[bar]`,
      );
      // The bar slides in from the left: its right edge is at W*t/length.
      chain.push(
        `${last}[bar]overlay=x='-w+W*t/${seconds(length)}':y=${y}:eval=frame:shortest=1[filled]`,
      );
      last = "[filled]";
      const marks = chapterStarts(b.chapters, length);
      const gap = Math.max(2, Math.round(width / 400) * 2);
      const boxes = marks.map(
        (at) =>
          `drawbox=x=${Math.round((width * at) / length - gap / 2)}:y=${y}:w=${gap}:h=${tall}:color=black@0.8:t=fill`,
      );
      chain.push(`${last}${[...boxes, "format=yuv420p"].join(",")}[v]`);
      return {
        inputs: [{ file_url: b.video_url }],
        filters: [{ filter: chain.join(";") }],
        outputs: [{ options: [opt("-map", "[v]"), opt("-map", "0:a?"), ...VIDEO_OUT] }],
      };
    },
  }),
];
