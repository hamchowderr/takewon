import type { CaptionLook } from "./captions";
import type { CaptionSpot } from "./looks";

/**
 * # Measuring a caption's colours
 *
 * A model can say where a caption is and what kind it is, but it guesses colours, and in
 * testing both Claude and Gemini missed that the words not yet said were drawn dimmer than
 * the one being said. So the toolkit crops the spot the model named out of one frame and
 * hands back its pixels, and these plain rules read the colours from them: the box is the
 * colour most of the spot is, and the letters are what is left, split into a bright and a
 * dim tone when there are two.
 */

/** Pixels across the measured crop; its height follows the spot's shape. */
export const MEASURE_WIDTH = 160;

/** The crop's size in pixels for a spot on a frame of this size. Both are even. */
export function measureSize(spot: CaptionSpot, width: number, height: number) {
  const [top, left, bottom, right] = spot.box;
  const spotWidth = ((right - left) / 1000) * width;
  const spotHeight = ((bottom - top) / 1000) * height;
  const tall = Math.round((MEASURE_WIDTH * spotHeight) / Math.max(1, spotWidth) / 2) * 2;
  return { width: MEASURE_WIDTH, height: Math.min(160, Math.max(8, tall)) };
}

/**
 * The toolkit request (/v1/ffmpeg/compose) for the spot's raw pixels: one frame at the
 * spot's time, cropped to the box, scaled small, as packed RGB bytes.
 */
export function captionMeasureRequest(
  videoUrl: string,
  spot: CaptionSpot,
  frame: { width: number; height: number },
): Record<string, unknown> {
  const [top, left, bottom, right] = spot.box.map((n) => n / 1000);
  const size = measureSize(spot, frame.width, frame.height);
  const crop = `crop=iw*${(right! - left!).toFixed(3)}:ih*${(bottom! - top!).toFixed(3)}:iw*${left!.toFixed(3)}:ih*${top!.toFixed(3)}`;
  return {
    inputs: [{ file_url: videoUrl, options: [{ option: "-ss", argument: spot.at }] }],
    filters: [{ filter: `[0:v]${crop},scale=${size.width}:${size.height}:flags=area[v]` }],
    outputs: [
      {
        options: [
          { option: "-map", argument: "[v]" },
          { option: "-frames:v", argument: 1 },
          { option: "-pix_fmt", argument: "rgb24" },
          { option: "-f", argument: "rawvideo" },
        ],
      },
    ],
  };
}

export interface CaptionColours {
  box: string;
  /** The brightest tone of the letters: the word being said when there are two tones. */
  bright: string;
  /** A second, dimmer tone of the letters, or null when every word is drawn alike. */
  dim: string | null;
}

type Rgb = [number, number, number];

const hex = (c: Rgb) =>
  `#${c
    .map((n) =>
      Math.round(Math.max(0, Math.min(255, n)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`.toUpperCase();
const lum = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const distance = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function median(pixels: Rgb[]): Rgb {
  const at = (k: 0 | 1 | 2) => {
    const sorted = pixels.map((p) => p[k]).sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)]!;
  };
  return [at(0), at(1), at(2)];
}

/**
 * The colours in a crop of packed RGB bytes, or null when there are too few pixels or no
 * letters stand out from the box.
 */
export function measureCaptionColours(
  bytes: Uint8Array,
  width: number,
  height: number,
): CaptionColours | null {
  const count = width * height;
  if (count < 64 || bytes.length < count * 3) return null;
  const pixels: Rgb[] = [];
  for (let i = 0; i < count; i++)
    pixels.push([bytes[i * 3]!, bytes[i * 3 + 1]!, bytes[i * 3 + 2]!]);

  // The box: the most common colour, found as the median of the pixels nearest the
  // overall median (letters are thin, so most of a caption's spot is box).
  const middle = median(pixels);
  const near = [...pixels].sort((a, b) => distance(a, middle) - distance(b, middle));
  const box = median(near.slice(0, Math.ceil(near.length / 2)));

  const letters = pixels.filter((p) => distance(p, box) > 60);
  if (letters.length < count * 0.02) return null;

  // Two tones by brightness (k-means with k = 2), kept apart only when they really differ.
  const l = letters.map(lum);
  const sorted = [...l].sort((a, b) => a - b);
  let centres = [
    sorted[Math.floor(sorted.length * 0.2)]!,
    sorted[Math.floor(sorted.length * 0.9)]!,
  ];
  let group: number[] = [];
  for (let round = 0; round < 10; round++) {
    group = l.map((v) => (Math.abs(v - centres[0]!) <= Math.abs(v - centres[1]!) ? 0 : 1));
    centres = [0, 1].map((k) => {
      const mine = l.filter((_, i) => group[i] === k);
      return mine.length ? mine.reduce((a, b) => a + b, 0) / mine.length : centres[k]!;
    });
  }
  const tone = (k: number) => {
    const mine = letters.filter((_, i) => group[i] === k);
    return mine.length ? median(mine) : null;
  };
  const dim = tone(0);
  const bright = tone(1) ?? dim!;
  const brightShare = group.filter((g) => g === 1).length / group.length;
  // Two tones: the dim one is clearly darker and is a real part of the letters, not the
  // soft edge of bright ones blending into the box.
  const twoTones =
    dim !== null &&
    lum(bright) - lum(dim) > 40 &&
    distance(dim, box) > 70 &&
    brightShare > 0.1 &&
    brightShare < 0.8;
  return { box: hex(box), bright: hex(bright), dim: twoTones ? hex(dim) : null };
}

/**
 * A caption look with measured colours in place of the model's guesses: the box's colour
 * when it is on a box, and the letters' tones. Two tones make it a highlight, the dim tone
 * for the line and the bright one for the word being said.
 */
export function withMeasuredColours(look: CaptionLook, measured: CaptionColours): CaptionLook {
  const out: CaptionLook = { ...look };
  if (out.box) out.box_color = measured.box;
  if (measured.dim && out.style !== "word_by_word") {
    out.style = out.style === "karaoke" ? "karaoke" : "highlight";
    out.line_color = measured.dim;
    out.word_color = measured.bright;
  } else {
    out.line_color = measured.bright;
  }
  return out;
}
