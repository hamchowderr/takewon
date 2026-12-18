import { z } from "zod";
import { defineStep, type StepDefinition } from "./define";
import { titleFromFileName } from "./editing-parts";

/**
 * The thumbnail kit: branded thumbnails and covers made from a video's best frames
 * (/v1/image/thumbnail on Chowderr's toolkit fork; docs/image/thumbnail.md there).
 *
 * The toolkit picks the frames itself (a face, sharp and well lit, spread through the
 * video), cuts the person out for the layouts that need it, and draws each layout once per
 * platform size with the platform's covered corners kept clear. One job makes every
 * version, so this is one step.
 */

export const THUMBNAIL_LAYOUTS = [
  "big_face",
  "sticker",
  "headline_bar",
  "clean_cover",
  "before_after",
  "big_number",
  "point_at",
  "episode",
] as const;
export type ThumbnailLayout = (typeof THUMBNAIL_LAYOUTS)[number];

export const THUMBNAIL_LAYOUT_LABELS: Record<ThumbnailLayout, string> = {
  big_face: "Big Face",
  sticker: "Sticker",
  headline_bar: "Headline Bar",
  clean_cover: "Clean Cover",
  before_after: "Before And After",
  big_number: "Big Number",
  point_at: "Point At It",
  episode: "Episode",
};

/** The toolkit's platform names, with the short code each one's files are named with. */
export const THUMBNAIL_PLATFORMS = {
  youtube: { label: "YouTube", code: "yt" },
  youtube_shorts: { label: "YouTube Shorts", code: "shorts" },
  youtube_podcast: { label: "YouTube podcast", code: "podcast" },
  instagram_reels: { label: "Instagram Reels", code: "reels" },
  tiktok: { label: "TikTok", code: "tiktok" },
  facebook: { label: "Facebook", code: "fb" },
  linkedin: { label: "LinkedIn", code: "li" },
} as const;
export type ThumbnailPlatform = keyof typeof THUMBNAIL_PLATFORMS;

/** What a person picks in the form: one platform, or a set made together. */
export const THUMBNAIL_SETS: Record<string, { label: string; platforms: ThumbnailPlatform[] }> = {
  youtube: { label: "YouTube", platforms: ["youtube"] },
  vertical: {
    label: "Shorts, Reels and TikTok",
    platforms: ["youtube_shorts", "instagram_reels", "tiktok"],
  },
  youtube_and_vertical: {
    label: "YouTube, Shorts, Reels and TikTok",
    platforms: ["youtube", "youtube_shorts", "instagram_reels", "tiktok"],
  },
  wide: { label: "YouTube, Facebook and LinkedIn", platforms: ["youtube", "facebook", "linkedin"] },
  podcast: { label: "YouTube podcast (square)", platforms: ["youtube_podcast"] },
  everywhere: {
    label: "Every platform",
    platforms: Object.keys(THUMBNAIL_PLATFORMS) as ThumbnailPlatform[],
  },
  youtube_shorts: { label: "YouTube Shorts", platforms: ["youtube_shorts"] },
  instagram_reels: { label: "Instagram Reels", platforms: ["instagram_reels"] },
  tiktok: { label: "TikTok", platforms: ["tiktok"] },
  facebook: { label: "Facebook", platforms: ["facebook"] },
  linkedin: { label: "LinkedIn", platforms: ["linkedin"] },
};
const SET_IDS = Object.keys(THUMBNAIL_SETS) as [string, ...string[]];

/** Thumbnails read at a glance, so the words are kept short. */
export const THUMBNAIL_MOST_WORDS = 8;

// Names a camera or phone gives a file: they say nothing a viewer could read.
const CAMERA_NAME =
  /^(img|dsc|dscn|dji|mvi|mov|vid|video|gopr|gx|pxl|screen recording|recording|clip|untitled)?[\s_-]*\d[\d\s_-]*$/i;

/**
 * The words for a thumbnail: the ones typed, else the name of the file that started the
 * run when it reads as words. At most THUMBNAIL_MOST_WORDS words; empty when there are none.
 */
export function thumbnailWords(typed: string | undefined, fileName: string | undefined): string {
  const words = typed?.trim() || titleFromFileName(fileName ?? "");
  if (!words || CAMERA_NAME.test(words)) return "";
  return words.split(/\s+/).slice(0, THUMBNAIL_MOST_WORDS).join(" ").slice(0, 120);
}

// The brand's colour may be a name; the toolkit takes hex only.
const NAMED: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  yellow: "#ffff00",
  orange: "#ffa500",
  purple: "#800080",
  pink: "#ffc0cb",
  gold: "#ffd700",
  navy: "#000080",
  teal: "#008080",
  grey: "#808080",
  gray: "#808080",
};

/** A colour as the toolkit takes it (#rrggbb), or undefined to use its default. */
export function hexColor(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (/^#[0-9A-Fa-f]{6}$/.test(value)) return value.toLowerCase();
  return NAMED[value.toLowerCase()];
}

/** Whether the words hold a number, which Big Number draws huge. */
export const hasNumber = (words: string) => /\d/.test(words);

/**
 * The layout actually asked for: Big Number with no number in the words becomes a Headline
 * Bar, and with no words at all every version is a Clean Cover, which needs none.
 */
export function usableLayout(layout: ThumbnailLayout, words: string): ThumbnailLayout {
  if (!words) return "clean_cover";
  if (layout === "big_number" && !hasNumber(words)) return "headline_bar";
  return layout;
}

/** The layout of each version, in order: the main one, then the other one, taking turns. */
export function versionLayouts(
  layout: ThumbnailLayout,
  other: ThumbnailLayout | undefined,
  versions: number,
): ThumbnailLayout[] {
  const turns = other && other !== layout ? [layout, other] : [layout];
  return Array.from({ length: versions }, (_, at) => turns[at % turns.length]!);
}

const layout = (what: string) =>
  z
    .enum(THUMBNAIL_LAYOUTS)
    .describe(what)
    .meta({ title: "Layout", choiceLabels: THUMBNAIL_LAYOUT_LABELS });

export const imageThumbnailKit = defineStep({
  id: "image-thumbnail",
  category: "image",
  title: "Make Thumbnails",
  description:
    "Makes branded thumbnails from the video's best frames (a face, sharp and well lit), in your brand colour, font and logo, sized for each platform with the corners the platform covers kept clear. Big Face and Sticker cut the person out; Headline Bar and Clean Cover use the whole frame. Makes up to three versions to pick from. Leave the words empty to use the name of the file that started the run.",
  endpoint: "/v1/image/thumbnail",
  method: "POST",
  output: "files",
  primaryInput: "video_url",
  brandInputs: { primary_color: "color", heading_font: "font", logo_url: "logo" },
  startInputs: { file_name: "file_name" },
  input: z.object({
    video_url: z.string().url().describe("The video to make thumbnails from"),
    words: z
      .string()
      .max(120)
      .optional()
      .describe(
        "The words on the thumbnail, a few at most. Put *stars* around words to show them in your accent colour. Empty uses the name of the file that started the run",
      )
      .meta({ title: "Words" }),
    file_name: z.string().max(500).optional().describe("The name of the file that started the run"),
    layout: layout("How the thumbnail is laid out").default("big_face"),
    other_layout: z
      .enum(THUMBNAIL_LAYOUTS)
      .optional()
      .describe("A second layout the versions take turns with, so you can compare the two")
      .meta({ title: "Other layout", choiceLabels: THUMBNAIL_LAYOUT_LABELS }),
    made_for: z
      .enum(SET_IDS)
      .default("youtube")
      .describe("Which platforms to make the thumbnails for; each gets its own size")
      .meta({
        title: "Made for",
        choiceLabels: Object.fromEntries(
          Object.entries(THUMBNAIL_SETS).map(([id, set]) => [id, set.label]),
        ),
      }),
    versions: z
      .number()
      .int()
      .min(1)
      .max(3)
      .default(3)
      .describe("How many versions to make, each from a different frame")
      .meta({ title: "Versions" }),
    primary_color: z
      .string()
      .regex(/^[A-Za-z]+$|^#[0-9A-Fa-f]{6}$/)
      .optional()
      .describe("The main colour, such as #FFCC00. Empty uses your brand colour")
      .meta({ title: "Colour" }),
    heading_font: z
      .string()
      .regex(/^[A-Za-z0-9 ._-]{1,60}$/)
      .optional()
      .describe("The font for the words. Empty uses your brand font")
      .meta({ title: "Font" }),
    logo_url: z.string().url().optional().describe("Your logo. Empty uses your brand logo"),
    all_caps: z
      .boolean()
      .default(true)
      .describe("Write the words in capitals")
      .meta({ title: "Capitals" }),
    episode: z
      .string()
      .regex(/^[A-Za-z0-9 #.-]{1,10}$/)
      .optional()
      .describe("For the Episode layout: the badge, such as EP 12 or S2 E4")
      .meta({ title: "Episode" }),
    after_second: z
      .number()
      .min(0)
      .optional()
      .describe(
        "For Before And After: the second the after picture is taken at. Empty takes it near the end of the video",
      )
      .meta({ title: "After picture at" }),
    png: z
      .boolean()
      .default(false)
      .describe("Also keep a PNG of each thumbnail, besides the JPEG")
      .meta({ title: "Also PNG" }),
    webhook_url: z.string().url().optional().describe("Webhook URL for async notification"),
    id: z.string().optional().describe("Custom job ID"),
  }),
  outputLabels: (input, count) => {
    const b = input as { made_for?: string; versions?: number; png?: boolean };
    const platforms = THUMBNAIL_SETS[b.made_for ?? "youtube"]?.platforms ?? ["youtube"];
    const labels: string[] = [];
    for (let version = 1; version <= (b.versions ?? 3); version++) {
      for (const platform of platforms) {
        const label = `${THUMBNAIL_PLATFORMS[platform].code}_v${version}`;
        labels.push(label);
        if (b.png) labels.push(label);
      }
    }
    return labels.slice(0, count);
  },
  toRequest: (b) => {
    const words = thumbnailWords(b.words, b.file_name);
    const main = usableLayout(b.layout, words);
    const other = words && b.other_layout ? usableLayout(b.other_layout, words) : undefined;
    const uses = new Set([main, other]);
    const primary = hexColor(b.primary_color);
    const brand = {
      ...(primary ? { primary } : {}),
      ...(b.heading_font ? { heading_font: b.heading_font } : {}),
      ...(b.logo_url ? { logo_url: b.logo_url } : {}),
    };
    return {
      video_url: b.video_url,
      layout: main,
      ...(other && other !== main ? { layouts: [other] } : {}),
      versions: b.versions,
      platforms: THUMBNAIL_SETS[b.made_for]?.platforms ?? ["youtube"],
      ...(words ? { words } : {}),
      ...(Object.keys(brand).length ? { brand } : {}),
      text_style: { all_caps: b.all_caps },
      ...(uses.has("episode") && b.episode ? { episode: b.episode } : {}),
      ...(uses.has("before_after") && b.after_second !== undefined
        ? { after_second: b.after_second }
        : {}),
      ...(b.png ? { png: true } : {}),
    };
  },
}) as unknown as StepDefinition;

/**
 * What a thumbnail file's code says: the platform it is sized for and its version, from a
 * label such as "yt_v2" (or "h02_yt_v2" when the video had a code of its own).
 */
export function thumbnailOfLabel(
  label: string | undefined,
): { platform: string; version: number } | null {
  const match = /(?:^|_)([a-z]+)_v([1-9])$/.exec(label ?? "");
  if (!match) return null;
  const found = Object.values(THUMBNAIL_PLATFORMS).find((one) => one.code === match[1]);
  return found ? { platform: found.label, version: Number(match[2]) } : null;
}

/**
 * The built-in thumbnail kits, in the Style Library's entry shape (kind "kit", kitKind
 * "thumbnail"; /mnt/project-files/style-library/Library Entry Shape.md). Colours, fonts and
 * the logo are not in them: they come from the brand kit when the step runs. The Style
 * Library lists these once it is built; a kit is applied as the Make Thumbnails settings.
 */
export interface ThumbnailKitEntry {
  id: `builtin:kit/${string}`;
  kind: "kit";
  kitKind: "thumbnail";
  name: string;
  summary: string;
  whenToUse: string;
  whenNotTo: string;
  tags: string[];
  owner: { level: "builtin" };
  status: "approved";
  version: 1;
  body: {
    settings: { layout: ThumbnailLayout; other_layout?: ThumbnailLayout; all_caps: boolean };
    items: { role: "thumbnail"; settings: { step: "image-thumbnail" } }[];
  };
}

const kit = (
  slug: string,
  name: string,
  summary: string,
  whenToUse: string,
  whenNotTo: string,
  tags: string[],
  settings: ThumbnailKitEntry["body"]["settings"],
): ThumbnailKitEntry => ({
  id: `builtin:kit/${slug}`,
  kind: "kit",
  kitKind: "thumbnail",
  name,
  summary,
  whenToUse,
  whenNotTo,
  tags: ["thumbnail", ...tags],
  owner: { level: "builtin" },
  status: "approved",
  version: 1,
  body: { settings, items: [{ role: "thumbnail", settings: { step: "image-thumbnail" } }] },
});

export const THUMBNAIL_KITS: ThumbnailKitEntry[] = [
  kit(
    "thumbnail-big-face",
    "Big Face",
    "The person cut out and large on one side, a few big words on the other, over the brand colour.",
    "Talking-head videos, interviews and podcasts where the person is the draw.",
    "Videos with nobody on screen, such as screen recordings or b-roll.",
    ["cut-out", "face", "bold"],
    { layout: "big_face", other_layout: "headline_bar", all_caps: true },
  ),
  kit(
    "thumbnail-sticker",
    "Sticker",
    "The person cut out with a white outline like a sticker, over the frame itself, with words in a tilted brand-colour box.",
    "Lively, personal videos and Shorts covers that should feel hand-made.",
    "Serious or corporate videos; a plain backdrop reads better there.",
    ["cut-out", "outline", "playful"],
    { layout: "sticker", other_layout: "big_face", all_caps: true },
  ),
  kit(
    "thumbnail-headline-bar",
    "Headline Bar",
    "The whole frame with a solid brand-colour bar holding the words.",
    "Any video, including ones with nobody on screen or busy frames.",
    "When the face should be the biggest thing; Big Face does that.",
    ["frame", "bar", "news"],
    { layout: "headline_bar", all_caps: true },
  ),
  kit(
    "thumbnail-clean-cover",
    "Clean Cover",
    "The frame alone with the logo, and a small title when there are words.",
    "Reels and TikTok covers that should look calm in the profile grid, and series covers.",
    "YouTube thumbnails that must win a click among others; use Big Face or Headline Bar.",
    ["frame", "minimal", "cover"],
    { layout: "clean_cover", all_caps: false },
  ),
  kit(
    "thumbnail-before-after",
    "Before And After",
    "Two moments side by side, tagged Before and After, with the words in a band.",
    "Makeovers, edits, tutorials and anything that shows a change.",
    "Videos where nothing changes between the start and the end.",
    ["comparison", "change", "split"],
    { layout: "before_after", all_caps: true },
  ),
  kit(
    "thumbnail-big-number",
    "Big Number",
    "The number in the words drawn huge in the brand colour, the rest under it, the person cut out beside.",
    "Lists, results and money: 5 lessons, $10K a month, 73% faster.",
    "Titles with no number; it becomes a Headline Bar there.",
    ["number", "list", "cut-out"],
    { layout: "big_number", other_layout: "big_face", all_caps: true },
  ),
  kit(
    "thumbnail-point-at-it",
    "Point At It",
    "The whole frame with a ring around one spot and an arrow to it from the words.",
    "Reviews, screen recordings and reveals where one thing in the picture matters.",
    "Talking heads with nothing in the frame worth pointing at.",
    ["arrow", "circle", "reveal"],
    { layout: "point_at", other_layout: "headline_bar", all_caps: true },
  ),
  kit(
    "thumbnail-episode",
    "Episode",
    "A series cover: the frame fading into the brand background, the title low and the episode number in a badge.",
    "Podcasts, series and weekly shows that should look alike from one episode to the next.",
    "One-off videos; the badge says it belongs to a series.",
    ["series", "podcast", "cover"],
    { layout: "episode", all_caps: true },
  ),
];
