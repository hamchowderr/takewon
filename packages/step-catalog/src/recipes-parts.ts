import { z } from "zod";
import { type StepDefinition, defineStep } from "./define";

/** Shared pieces of the recipes: FFmpeg options, blanks and request builders. */

const ENDPOINT = "/v1/ffmpeg/compose";

type Option = { option: string; argument?: string | number };
const opt = (option: string, argument?: string | number): Option =>
  argument === undefined ? { option } : { option, argument };

const X264: Option[] = [
  opt("-c:v", "libx264"),
  opt("-crf", 21),
  opt("-preset", "veryfast"),
  opt("-f", "mp4"),
];
// The toolkit names an image2 output .png, so the picture is left as a PNG.
const STILL: Option[] = [opt("-frames:v", 1), opt("-f", "image2")];

function request(urls: string[], filters: string[], options: Option[]) {
  return {
    inputs: urls.map((file_url) => ({ file_url })),
    filters: filters.map((filter) => ({ filter })),
    outputs: [{ options }],
  };
}

/**
 * Makes any text safe to put in a drawtext filter. FFmpeg reads it three times: as a
 * filter graph, as the filter's options, and as text with %{...} expansions.
 */
export function drawtextValue(text: string): string {
  const expanded = text
    .replace(/[\r\n]+/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%");
  const asOption = expanded.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
  return `'${asOption.replace(/'/g, "'\\''")}'`;
}

// Blanks that end up inside a filter graph are limited to what cannot break out of it.
const url = (what: string) => z.string().url().describe(what);
const text = (what: string) => z.string().min(1).max(500).describe(what);
const number = (what: string, min: number, max: number) =>
  z.number().min(min).max(max).describe(what);
const whole = (what: string, min: number, max: number) => number(what, min, max).int();
const color = z
  .string()
  .regex(/^[A-Za-z]+$|^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/)
  .describe("A colour name such as white, or a hex value such as #FFCC00");
const font = z
  .string()
  .regex(/^[A-Za-z0-9 ._-]{1,80}$/)
  .describe("A font name");

// Top right first: it is where viewers expect a channel's logo, and the default.
const LOGO_CORNERS = [
  "top right",
  "top left",
  "bottom left",
  "bottom right",
  "top middle",
  "bottom middle",
] as const;

const textBlanks = {
  video_url: url("The video to write on"),
  text: text("The words to show"),
  font: font.default("The Bold Font"),
  font_size: whole("Text size in pixels", 8, 400).default(50),
  font_color: color.default("white"),
};
type TextBlanks = { text: string; font: string; font_size: number; font_color: string };
const CENTRED = "x=(w-text_w)/2:y=(h-text_h)/2";
const drawtext = (b: TextBlanks, extra: string, shown = drawtextValue(b.text)) =>
  `drawtext=font='${b.font}':text=${shown}:fontsize=${b.font_size}:fontcolor=${b.font_color}${extra}`;

/** A recipe that writes text over a video; they differ only in the extra blanks and options. */
function textRecipe<Extra extends z.ZodRawShape>(args: {
  id: string;
  title: string;
  description: string;
  extra: Extra;
  filter: (blanks: TextBlanks & z.output<z.ZodObject<Extra>>) => string;
}): StepDefinition {
  const input = z.object({ ...textBlanks, ...args.extra });
  return defineStep({
    id: args.id,
    category: "recipe",
    title: args.title,
    description: args.description,
    endpoint: ENDPOINT,
    method: "POST",
    output: "files",
    primaryInput: "video_url",
    brandInputs: { font: "font", font_color: "color" },
    input,
    toRequest: (blanks) => {
      const filled = blanks as unknown as { video_url: string } & TextBlanks &
        z.output<z.ZodObject<Extra>>;
      return request([filled.video_url], [args.filter(filled)], X264);
    },
  }) as unknown as StepDefinition;
}

function recipe<Shape extends z.ZodRawShape>(args: {
  id: string;
  title: string;
  description: string;
  primaryInput: (keyof Shape & string) | null;
  listInput?: { field: string; itemKey: string };
  brandInputs?: StepDefinition["brandInputs"];
  /** Codes for its files when the file it works on has one; see StepDefinition. */
  followLabels?: (blanks: z.output<z.ZodObject<Shape>>) => string[];
  blanks: Shape;
  toRequest: (blanks: z.output<z.ZodObject<Shape>>) => Record<string, unknown>;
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
    ...(args.followLabels
      ? {
          outputLabels: args.followLabels as unknown as StepDefinition["outputLabels"],
          labelsFollow: true,
        }
      : {}),
    input: z.object(args.blanks),
    toRequest: args.toRequest,
  }) as unknown as StepDefinition;
}

/** The pieces recipes.ts and recipes-more.ts build their recipes from. */
export const recipeParts = {
  opt,
  X264,
  STILL,
  request,
  url,
  text,
  number,
  whole,
  color,
  LOGO_CORNERS,
  CENTRED,
  drawtext,
  textRecipe,
  recipe,
};
