import {
  type FrameLook,
  frameLookOf,
  LOOK_FILLS,
  type LookFill,
  type LookShape,
} from "@takewon/step-catalog";

import { builtinId } from "../ids";
import type { StyleEntry } from "../types";

/**
 * Looks kits. A looks kit is a colour grade and a way of filling the frame when a video of
 * another shape is put into the one asked for (cut to fill, a blurred copy behind, or
 * bars). The Match A Saved Look step uses them by name beside a team's own saved looks.
 */

type Grade = Pick<FrameLook, "brightness" | "contrast" | "saturation" | "warmth">;

const GRADES: { slug: string; name: string; summary: string; tags: string[]; grade: Grade }[] = [
  {
    slug: "natural",
    name: "Natural",
    summary: "The colour as it was filmed.",
    tags: ["natural", "clean"],
    grade: { brightness: 0, contrast: 1, saturation: 1, warmth: 0 },
  },
  {
    slug: "warm",
    name: "Warm",
    summary: "A little warmer and richer, like late sun.",
    tags: ["warm", "friendly"],
    grade: { brightness: 0.02, contrast: 1.05, saturation: 1.1, warmth: 0.4 },
  },
  {
    slug: "golden",
    name: "Golden",
    summary: "Strongly warm and bright, like golden hour.",
    tags: ["warm", "golden", "travel"],
    grade: { brightness: 0.03, contrast: 1.05, saturation: 1.15, warmth: 0.7 },
  },
  {
    slug: "cool",
    name: "Cool",
    summary: "A little cooler and cleaner, toward blue.",
    tags: ["cool", "tech", "clean"],
    grade: { brightness: 0, contrast: 1.05, saturation: 0.95, warmth: -0.4 },
  },
  {
    slug: "punchy",
    name: "Punchy",
    summary: "More contrast and stronger colour, so it stands out in a feed.",
    tags: ["punchy", "bold", "short-form"],
    grade: { brightness: 0.02, contrast: 1.2, saturation: 1.3, warmth: 0 },
  },
  {
    slug: "vivid",
    name: "Vivid",
    summary: "Very strong colour for bright, playful videos.",
    tags: ["vivid", "colourful", "playful"],
    grade: { brightness: 0.02, contrast: 1.1, saturation: 1.6, warmth: 0.1 },
  },
  {
    slug: "soft",
    name: "Soft",
    summary: "Gentle contrast and softer colour, a little brighter.",
    tags: ["soft", "lifestyle", "calm"],
    grade: { brightness: 0.04, contrast: 0.85, saturation: 0.9, warmth: 0.1 },
  },
  {
    slug: "faded",
    name: "Faded",
    summary: "Flat, washed-out colour like an old print.",
    tags: ["faded", "vintage", "film"],
    grade: { brightness: 0.05, contrast: 0.8, saturation: 0.75, warmth: 0.1 },
  },
  {
    slug: "moody",
    name: "Moody",
    summary: "Darker and cooler with less colour, for a serious feel.",
    tags: ["moody", "dark", "film"],
    grade: { brightness: -0.06, contrast: 1.15, saturation: 0.8, warmth: -0.2 },
  },
  {
    slug: "black-and-white",
    name: "Black And White",
    summary: "No colour, with a little more contrast.",
    tags: ["black and white", "mono", "classic"],
    grade: { brightness: 0, contrast: 1.15, saturation: 0, warmth: 0 },
  },
];

/** The library id of a colour grade ("warm" -> builtin:grade/warm). */
export const gradeId = (slug: string) => builtinId("grade", slug);

/** Takewon's own colour grades. */
export const BUILTIN_GRADES: StyleEntry[] = GRADES.map((grade) => ({
  id: gradeId(grade.slug),
  kind: "grade",
  name: grade.name,
  summary: grade.summary,
  whenToUse: "To give every video the same colour.",
  whenNotTo: "",
  group: "Colour grades",
  tags: ["look", "colour", "grade", ...grade.tags],
  owner: { level: "builtin" },
  preview: null,
  status: "approved",
  version: 1,
  body: { ...grade.grade },
}));

/** One kit item: the colour grade, and how a picture of another shape is fitted. */
export interface LooksKitItem {
  ref: string;
  role: "grade";
  settings: { fill: LookFill };
}

const KITS: {
  slug: string;
  name: string;
  summary: string;
  whenToUse: string;
  tags: string[];
  grade: string;
  fill: LookFill;
}[] = [
  {
    slug: "looks-warm-creator",
    name: "Warm Creator",
    summary: "Warm colour, with a blurred copy behind a picture of another shape.",
    whenToUse: "Creators, coaches and friendly talking-head videos.",
    tags: ["warm", "creator", "blur"],
    grade: "warm",
    fill: "blur",
  },
  {
    slug: "looks-clean-corporate",
    name: "Clean Corporate",
    summary: "The colour as filmed, with plain bars round a picture of another shape.",
    whenToUse: "Company updates, webinars and courses.",
    tags: ["clean", "corporate", "bars"],
    grade: "natural",
    fill: "bars",
  },
  {
    slug: "looks-punchy-short-form",
    name: "Punchy Short-Form",
    summary: "Strong contrast and colour, cut to fill the frame.",
    whenToUse: "Short clips that need to stop the scroll.",
    tags: ["punchy", "short-form", "crop"],
    grade: "punchy",
    fill: "crop",
  },
  {
    slug: "looks-moody-film",
    name: "Moody Film",
    summary: "Dark, cool colour, cut to fill the frame.",
    whenToUse: "Stories, documentaries and serious topics.",
    tags: ["moody", "film", "crop"],
    grade: "moody",
    fill: "crop",
  },
  {
    slug: "looks-soft-lifestyle",
    name: "Soft Lifestyle",
    summary: "Soft, bright colour, with a blurred copy behind.",
    whenToUse: "Lifestyle, wellness and beauty videos.",
    tags: ["soft", "lifestyle", "blur"],
    grade: "soft",
    fill: "blur",
  },
  {
    slug: "looks-black-and-white",
    name: "Black And White",
    summary: "No colour and a little more contrast, cut to fill the frame.",
    whenToUse: "Interviews, quotes and dramatic moments.",
    tags: ["black and white", "mono", "classic"],
    grade: "black-and-white",
    fill: "crop",
  },
];

/** Takewon's own looks kits. */
export const BUILTIN_LOOKS_KITS: StyleEntry[] = KITS.map((kit) => ({
  id: builtinId("kit", kit.slug),
  kind: "kit",
  kitKind: "looks",
  name: kit.name,
  summary: kit.summary,
  whenToUse: kit.whenToUse,
  whenNotTo: "",
  group: "Looks kits",
  tags: ["looks", "colour", "kit", ...kit.tags],
  owner: { level: "builtin" },
  preview: null,
  status: "approved",
  version: 1,
  body: {
    items: [
      { ref: gradeId(kit.grade), role: "grade", settings: { fill: kit.fill } },
    ] satisfies LooksKitItem[],
  },
}));

/**
 * The look a looks kit (or a single colour grade) puts a video into, in one shape, or
 * null when it is neither. Every value is kept in its range, as a saved look's is.
 */
export function frameLookFromKit(
  entry: StyleEntry,
  entryOf: (id: string) => StyleEntry | null,
  shape: LookShape = "vertical",
): FrameLook | null {
  if (entry.kind === "grade") return frameLookOf({ ...entry.body, shape, fill: "crop" });
  if (entry.kind !== "kit" || entry.kitKind !== "looks") return null;
  const items = Array.isArray(entry.body.items) ? (entry.body.items as LooksKitItem[]) : [];
  const item = items.find((one) => one.role === "grade");
  const grade = item ? entryOf(item.ref) : null;
  if (!grade || grade.kind !== "grade") return null;
  const fill = LOOK_FILLS.includes(item!.settings?.fill) ? item!.settings.fill : "crop";
  return frameLookOf({ ...grade.body, shape, fill });
}
