import { z } from "zod";
import { defineStep, type FileFacts, type MediaFacts, type StepDefinition } from "./define";
import { drawtextValue } from "./recipes-parts";

/** Shared pieces of the editing, variant and other compose steps: FFmpeg options, blanks and request builders. */

const ENDPOINT = "/v1/ffmpeg/compose";

export type Option = { option: string; argument?: string | number };
export const opt = (option: string, argument?: string | number): Option =>
  argument === undefined ? { option } : { option, argument };

export const VIDEO_OUT: Option[] = [
  opt("-c:v", "libx264"),
  opt("-preset", "veryfast"),
  opt("-crf", 21),
  opt("-c:a", "aac"),
  opt("-b:a", "192k"),
  opt("-movflags", "+faststart"),
  opt("-f", "mp4"),
];
export const PICTURE_OUT: Option[] = [opt("-frames:v", 1), opt("-f", "image2")];

export const url = (what: string) => z.string().url().describe(what);
export const text = (what: string) => z.string().min(1).max(500).describe(what);
export const number = (what: string, min: number, max: number) =>
  z.number().min(min).max(max).describe(what);
export const whole = (what: string, min: number, max: number) => number(what, min, max).int();
export const choice = <T extends string>(values: readonly [T, ...T[]], what: string) =>
  z.enum(values).describe(what);
// Values that end up inside a filter graph are limited to what cannot break out of it.
export const color = z
  .string()
  .regex(/^[A-Za-z]+$|^#[0-9A-Fa-f]{6}$/)
  .describe("A colour name such as white, or a hex value such as #FFCC00");
export const font = z
  .string()
  .regex(/^[A-Za-z0-9 ._-]{1,80}$/)
  .describe("A font name");

/** Rounds down to an even number, which H.264 needs for a width or height. */
export const evenDown = (value: number) => Math.max(2, Math.floor(value / 2) * 2);

/** The frame rate to make a video at: the file's own when known and sensible, else 30. */
export function rateOf(facts: MediaFacts | undefined): number {
  const fps = facts?.fps;
  return fps && fps >= 10 && fps <= 120 ? Math.round(fps * 1000) / 1000 : 30;
}

/** Seconds as FFmpeg reads them, without a long tail of decimals. */
export const seconds = (value: number) => String(Math.round(value * 1000) / 1000);

/** Whether a file is known to have no sound. Unknown counts as having sound. */
export const silent = (facts: MediaFacts | undefined) => facts?.hasAudio === false;

export function editStep<Shape extends z.ZodRawShape>(args: {
  id: string;
  title: string;
  description: string;
  primaryInput: (keyof Shape & string) | null;
  listInput?: { field: string; itemKey: string };
  brandInputs?: StepDefinition["brandInputs"];
  startInputs?: StepDefinition["startInputs"];
  readsFirst?: (keyof Shape & string)[];
  readsPauses?: (keyof Shape & string)[];
  readsBeats?: (keyof Shape & string)[];
  readsCuts?: (keyof Shape & string)[];
  readsSync?: { field: keyof Shape & string; against: keyof Shape & string };
  readsWords?: (blanks: z.output<z.ZodObject<Shape>>) => string[];
  askFirst?: (keyof Shape & string)[];
  outputLabels?: (blanks: z.output<z.ZodObject<Shape>>, count: number) => string[];
  labelsFollow?: boolean;
  skipsWithout?: keyof Shape & string;
  blanks: Shape;
  toRequest: (blanks: z.output<z.ZodObject<Shape>>, facts: FileFacts) => Record<string, unknown>;
}): StepDefinition {
  return defineStep({
    id: args.id,
    category: "recipe",
    title: args.title,
    description: args.description,
    endpoint: ENDPOINT,
    method: "POST",
    output: "files",
    primaryInput: args.primaryInput,
    listInput: args.listInput,
    brandInputs: args.brandInputs,
    startInputs: args.startInputs,
    readsFirst: args.readsFirst,
    readsPauses: args.readsPauses,
    ...(args.readsBeats ? { readsBeats: args.readsBeats } : {}),
    ...(args.readsCuts ? { readsCuts: args.readsCuts } : {}),
    ...(args.readsSync ? { readsSync: args.readsSync } : {}),
    readsWords: args.readsWords as StepDefinition["readsWords"],
    askFirst: args.askFirst,
    outputLabels: args.outputLabels as StepDefinition["outputLabels"],
    ...(args.labelsFollow ? { labelsFollow: true } : {}),
    ...(args.skipsWithout ? { skipsWithout: args.skipsWithout } : {}),
    input: z.object(args.blanks),
    toRequest: args.toRequest,
  }) as unknown as StepDefinition;
}

/**
 * Splits words into lines of at most `longest` letters, so a card's text wraps instead
 * of running off the edge. A word longer than a line is broken.
 */
export function wrapLines(words: string, longest: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (let word of words.replace(/\s+/g, " ").trim().split(" ")) {
    while (word.length > longest) {
      if (line) lines.push(line);
      lines.push(word.slice(0, longest));
      word = word.slice(longest);
      line = "";
    }
    if (!word) continue;
    if (!line) line = word;
    else if (line.length + 1 + word.length <= longest) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** A file name made readable as a title: no ending, and spaces for dashes and underscores. */
export function titleFromFileName(fileName: string): string {
  return fileName
    .replace(/^.*[\\/]/, "")
    .replace(/\.[A-Za-z0-9]{1,5}$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * drawtext filters that write `lines` as a centred block. The size follows the picture
 * (`w` and `h`), so the same settings suit a square card and a tall one.
 *   top: where the block's middle sits, as a share of the height (0.5 is the middle).
 */
export function textBlock(args: {
  lines: string[];
  font: string;
  color: string;
  /** Most letters on one line, which sets how big the letters can be. */
  longest: number;
  top?: number;
  /** The share of the width the longest line may take. */
  widthShare?: number;
  /** The share of the height the whole block may take. */
  heightShare?: number;
  /** Extra drawtext options, such as a shadow. */
  extra?: string;
}): string[] {
  const { lines } = args;
  const longest = Math.max(args.longest, ...lines.map((line) => line.length), 1);
  // About half a font size per letter, so this many letters fill the width share. The
  // value is quoted in the filter, so its comma needs no escaping.
  const size = `min(w*${args.widthShare ?? 0.86}*1.9/${longest},h*${args.heightShare ?? 0.6}/${
    lines.length * 1.3
  })`;
  const middle = args.top ?? 0.5;
  return lines.map(
    (line, index) =>
      `drawtext=font='${args.font}':text=${drawtextValue(line)}:fontsize='${size}':fontcolor=${
        args.color
      }:x='(w-text_w)/2':y='h*${middle}-${lines.length}*(${size})*1.3/2+${index}*(${size})*1.3'${
        args.extra ?? ""
      }`,
  );
}

const ORDER_CHOICES = ["with the main video", "with the other video"] as const;
const SOUND_CHOICES = ["both", "main video only", "other video only"] as const;

/**
 * The sound of a two-video layout. The video that decides the length goes first, so the
 * mix ends with it; when both lengths are known the output is also cut to that length.
 */
export function twoVideoSound(
  sound: (typeof SOUND_CHOICES)[number],
  facts: FileFacts,
  endsWithOther: boolean,
): { filters: string[]; map: Option[]; length: number | undefined } {
  const main = facts.video_url;
  const other = facts.other_video_url;
  const length = (endsWithOther ? other : main)?.duration;
  const wanted = [
    ...(sound !== "other video only" && !silent(main) ? [0] : []),
    ...(sound !== "main video only" && !silent(other) ? [1] : []),
  ];
  if (endsWithOther) wanted.reverse();
  if (wanted.length === 0) return { filters: [], map: [], length };
  if (wanted.length === 1) return { filters: [], map: [opt("-map", `${wanted[0]}:a`)], length };
  return {
    filters: [
      `${wanted.map((index) => `[${index}:a]`).join("")}amix=inputs=2:duration=first:normalize=0[a]`,
    ],
    map: [opt("-map", "[a]")],
    length,
  };
}

/** A picture or video of `w` by `h` that fills the box, cut at the edges rather than squashed. */
export const fill = (w: number, h: number) =>
  `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1`;

/**
 * Two videos in one frame, stacked or side by side. `first` and `second` are the sizes of
 * the main and other video's parts; the divider sits between them.
 */
export function splitScreen(
  blanks: {
    video_url: string;
    other_video_url: string;
    divider: number;
    divider_color: string;
    sound: (typeof SOUND_CHOICES)[number];
    ends: (typeof ORDER_CHOICES)[number];
  },
  facts: FileFacts,
  layout: { stack: "vstack" | "hstack"; first: [number, number]; second: [number, number] },
) {
  const endsWithOther = blanks.ends === "with the other video";
  const rate = rateOf(facts.video_url);
  // The video that does not decide the length holds its last frame if it ends first.
  const hold = ",tpad=stop_mode=clone:stop_duration=86400";
  const [w1, h1] = layout.first;
  const [w2, h2] = layout.second;
  const parts = [
    `[0:v]${fill(w1, h1)},fps=${rate}${endsWithOther ? hold : ""}[first]`,
    `[1:v]${fill(w2, h2)},fps=${rate}${endsWithOther ? "" : hold}[second]`,
  ];
  const line =
    blanks.divider > 0
      ? layout.stack === "vstack"
        ? `${w1}x${blanks.divider}`
        : `${blanks.divider}x${h1}`
      : null;
  if (line) parts.push(`color=c=${blanks.divider_color}:s=${line}:r=${rate}[line]`);
  const order = line ? "[first][line][second]" : "[first][second]";
  parts.push(`${order}${layout.stack}=inputs=${line ? 3 : 2}:shortest=1,format=yuv420p[v]`);
  const sound = twoVideoSound(blanks.sound, facts, endsWithOther);
  return {
    inputs: [{ file_url: blanks.video_url }, { file_url: blanks.other_video_url }],
    filters: [...parts, ...sound.filters].map((filter) => ({ filter })),
    outputs: [
      {
        options: [
          opt("-map", "[v]"),
          ...sound.map,
          ...(sound.length ? [opt("-t", seconds(sound.length))] : []),
          ...VIDEO_OUT,
        ],
      },
    ],
  };
}

export const twoVideoBlanks = {
  video_url: url("The main video"),
  other_video_url: url("The other video"),
  sound: choice(SOUND_CHOICES, "Whose sound to keep").default("both"),
  ends: choice(
    ORDER_CHOICES,
    "When the finished video ends. The other one holds its last frame if it is shorter.",
  ).default("with the main video"),
};

export const PIP_SIZES = { small: 0.25, medium: 0.35, large: 0.45 } as const;
export const CORNERS = ["bottom right", "bottom left", "top right", "top left"] as const;

export const SHAPES = {
  vertical: [1080, 1920],
  square: [1080, 1080],
  "four by five": [1080, 1350],
  wide: [1920, 1080],
} as const;
export const SHAPE_NAMES = Object.keys(SHAPES) as [keyof typeof SHAPES, ...(keyof typeof SHAPES)[]];

export const SPEAKER_SIZES = { "full frame": 1, large: 0.8, medium: 0.6, small: 0.45 } as const;

export const FORMATS = {
  MP4: { format: "mp4", video: true },
  MOV: { format: "mov", video: true },
  WebM: { format: "webm", video: true },
  MP3: { format: "mp3", video: false },
  WAV: { format: "wav", video: false },
} as const;

/** The pieces other compose steps build with (variants.ts). Not part of the package's API. */
export const composeParts = {
  opt,
  VIDEO_OUT,
  url,
  text,
  number,
  whole,
  choice,
  color,
  font,
  evenDown,
  rateOf,
  seconds,
  silent,
  editStep,
  textBlock,
  SHAPES,
  SHAPE_NAMES,
};
