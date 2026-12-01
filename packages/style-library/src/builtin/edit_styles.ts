import {
  CLEANUP_DEFAULTS,
  type EditStyleRecipe,
  getPreset,
  tidyRecipe,
} from "@takewon/automation-core";

import { builtinId, parseId } from "../ids";
import type { StyleEntry } from "../types";

/**
 * # Edit styles
 *
 * Each edit style is one pick that sets the whole edit: the cut, the captions, the motion
 * graphics, the B-Roll, the colour and the sound. Its body is a list of items, one per
 * part ("role"), pointing at other library entries by id where there is one and holding
 * plain settings where there is not (agreed in "Library Entry Shape.md"):
 *
 * - cut: Clean Up Pauses And Retakes settings, no ref.
 * - captions: ref builtin:caption_look/<kind> or a saved caption style; settings.captionStyle
 *   names the caption style the caption step uses.
 * - motion: ref builtin:motion_preset/<id>; settings plan, behind, outline, punchIns.
 * - broll: B-Roll settings, no ref.
 * - grade: brightness, contrast, saturation, warmth, no ref until built-in grades exist.
 * - sounds: settings.level, no ref until the sound kit lands.
 * - mix: settings.music and settings.loudness, no ref.
 *
 * A part with no item is left out of the edit. Brand values never go in a style.
 * Names are our own and never a real person's.
 */

export interface EditStyleItem {
  role: "cut" | "captions" | "motion" | "broll" | "grade" | "sounds" | "mix";
  ref?: string;
  settings?: Record<string, unknown>;
}

export interface EditStyleBody {
  items: EditStyleItem[];
  /** What the style is filmed for, shown as the group on the page. */
  filmed: string;
  /** Shapes it suits; empty means any. */
  shapes: ("vertical" | "wide" | "square")[];
}

const cut = (cutPausesOver: number, leavePause: number): EditStyleItem => ({
  role: "cut",
  settings: { cutPausesOver, leavePause, retakes: true },
});

const CAPTION_KIND: Record<string, string> = {
  "Bold highlight": "highlight",
  Clean: "classic",
  Karaoke: "karaoke",
  "One word": "word_by_word",
};

/** Captions in one of today's built-in caption styles, or "" for the team's own. */
const captions = (captionStyle: string): EditStyleItem => ({
  role: "captions",
  ...(captionStyle ? { ref: builtinId("caption_look", CAPTION_KIND[captionStyle]!) } : {}),
  settings: { captionStyle },
});

const motion = (
  preset: string,
  flags: { plan?: boolean; behind?: boolean; outline?: boolean; punchIns?: boolean } = {},
): EditStyleItem => ({
  role: "motion",
  ref: builtinId("motion_preset", preset),
  settings: {
    plan: flags.plan === true,
    behind: flags.behind === true,
    outline: flags.outline === true,
    punchIns: flags.punchIns === true,
  },
});

const broll = (often: "light" | "medium" | "busy", look: "full" | "window" = "full") => ({
  role: "broll" as const,
  settings: { often, seconds: 3, look },
});

const grade = (
  values: Partial<Record<"brightness" | "contrast" | "saturation" | "warmth", number>>,
) => ({
  role: "grade" as const,
  settings: { brightness: 0, contrast: 1, saturation: 1, warmth: 0, ...values },
});

const sounds = (level: "off" | "light" | "heavy"): EditStyleItem => ({
  role: "sounds",
  settings: { level },
});

const mix = (music: boolean): EditStyleItem => ({
  role: "mix",
  settings: { music, loudness: true },
});

/** The part makers, for edit styles drafted from words or copied from a video (edit-style-draft.ts). */
export const EDIT_PARTS = { cut, captions, motion, broll, grade, sounds, mix };

function style(
  slug: string,
  name: string,
  filmed: string,
  summary: string,
  whenToUse: string,
  whenNotTo: string,
  tags: string[],
  items: EditStyleItem[],
): StyleEntry {
  const body: EditStyleBody = { items, filmed, shapes: [] };
  return {
    id: builtinId("edit_style", slug),
    kind: "edit_style",
    name,
    summary,
    whenToUse,
    whenNotTo,
    group: filmed,
    tags: ["edit style", filmed.toLowerCase(), ...tags],
    owner: { level: "builtin" },
    preview: null,
    status: "approved",
    version: 1,
    body: body as unknown as Record<string, unknown>,
  };
}

/** The first twelve styles: every part each one uses exists today. */
export const BUILTIN_EDIT_STYLES: StyleEntry[] = [
  style(
    "boardroom",
    "Boardroom",
    "Sit-down",
    "Tight cuts, clean captions, a card for every number said and big words behind you, over a soft music bed.",
    "Sit-down business, finance and results talks full of numbers.",
    "Casual phone videos, where it feels too formal.",
    ["numbers", "business", "behind"],
    [
      cut(0.5, 0.2),
      captions("Clean"),
      motion("business-numbers", { behind: true }),
      grade({ contrast: 1.05 }),
      sounds("light"),
      mix(true),
    ],
  ),
  style(
    "keynote",
    "Keynote",
    "Sit-down",
    "Title, chapter and quote cards, clean captions and a few cutaways in a window, slightly warm.",
    "Talks, explainers and teaching from a desk or a stage.",
    "Fast short clips that need a hook every few seconds.",
    ["explainer", "chapters", "quotes"],
    [
      cut(0.6, 0.25),
      captions("Clean"),
      motion("explainer"),
      broll("light", "window"),
      grade({ warmth: 0.1 }),
      sounds("light"),
      mix(false),
    ],
  ),
  style(
    "fireside",
    "Fireside",
    "Sit-down",
    "Barely edited: gentle cuts that keep your breaths, plain captions, your name once, warm colour and quiet music.",
    "Advice, stories and opinion where your face is the brand.",
    "Hype, product or sales clips.",
    ["calm", "warm", "minimal"],
    [
      cut(1, 0.4),
      captions("Clean"),
      motion("clean-talking-head"),
      grade({ warmth: 0.25, saturation: 0.95 }),
      sounds("off"),
      mix(true),
    ],
  ),
  style(
    "pocket",
    "Pocket",
    "Phone",
    "A selfie edit: tight cuts, karaoke captions, key words and numbers planned by AI, with a punch-in as each lands.",
    "Phone videos talking straight to camera.",
    "Long sit-down videos.",
    ["selfie", "phone", "karaoke", "punch-in"],
    [
      cut(0.45, 0.15),
      captions("Karaoke"),
      motion("split-explain", { plan: true, punchIns: true }),
      sounds("light"),
      mix(false),
    ],
  ),
  style(
    "rapid-fire",
    "Rapid Fire",
    "Any",
    "The tightest cut, one word at a time, a slam every few seconds, punch-ins, cutaways and heavy sounds.",
    "Short hooks, reels and shorts that must hold attention.",
    "Calm or serious topics.",
    ["fast", "hook", "punchy", "shorts"],
    [
      cut(0.3, 0.1),
      captions("One word"),
      motion("bold-hook", { punchIns: true }),
      broll("medium"),
      grade({ contrast: 1.15, saturation: 1.1 }),
      sounds("heavy"),
      mix(false),
    ],
  ),
  style(
    "whiteboard",
    "Whiteboard",
    "Teaching",
    "Hand-drawn cards at each idea, a sketched outline around you, highlight captions and a few cutaways.",
    "Lessons, how-tos and explaining an idea.",
    "Product launches and hype.",
    ["teaching", "hand-drawn", "sketch"],
    [
      cut(0.6, 0.25),
      captions("Bold highlight"),
      motion("hand-drawn", { outline: true }),
      broll("light"),
      sounds("light"),
      mix(false),
    ],
  ),
  style(
    "lecture-hall",
    "Lecture Hall",
    "Teaching",
    "Long-form and quiet: gentle cuts, plain captions, names and chapter cards only, no sounds.",
    "Lectures, webinars and long lessons.",
    "Short clips, where it feels slow.",
    ["long", "chapters", "quiet"],
    [cut(0.9, 0.35), captions("Clean"), motion("documentary"), sounds("off"), mix(false)],
  ),
  style(
    "two-mics",
    "Two Mics",
    "Podcast",
    "Speaker names, the episode title, quote cards and highlight captions.",
    "Podcast and interview clips.",
    "A single speaker filmed alone.",
    ["podcast", "interview", "quotes"],
    [
      cut(0.6, 0.25),
      captions("Bold highlight"),
      motion("podcast-clip"),
      sounds("light"),
      mix(false),
    ],
  ),
  style(
    "testimonial",
    "Testimonial",
    "Review",
    "Clean captions, the speaker's name and a follow card at the end, warm colour and a soft music bed.",
    "Customer reviews, UGC and case-study clips.",
    "Fast hooks and entertainment.",
    ["review", "ugc", "customer"],
    [
      cut(0.6, 0.25),
      captions("Clean"),
      motion("clean-talking-head"),
      grade({ warmth: 0.1 }),
      sounds("off"),
      mix(true),
    ],
  ),
  style(
    "sunday-morning",
    "Sunday Morning",
    "Lifestyle",
    "Gentle cuts, soft words and the handle, cutaways, bright warm colour and quiet music.",
    "Lifestyle, travel, food and day-in-the-life videos.",
    "Business and numbers talks.",
    ["lifestyle", "soft", "warm", "bright"],
    [
      cut(0.8, 0.3),
      captions("Bold highlight"),
      motion("soft-lifestyle"),
      broll("medium"),
      grade({ brightness: 0.05, saturation: 1.05, warmth: 0.3 }),
      sounds("light"),
      mix(true),
    ],
  ),
  style(
    "just-captions",
    "Just Captions",
    "Any",
    "Pauses taken down and your team's captions, nothing else.",
    "When the video is already edited and only needs captions.",
    "Talks that need graphics or B-Roll to hold attention.",
    ["captions", "minimal"],
    [
      cut(CLEANUP_DEFAULTS.cutPausesOver, CLEANUP_DEFAULTS.leavePause),
      captions(""),
      sounds("off"),
      mix(false),
    ],
  ),
  style(
    "bare-take",
    "Bare Take",
    "Any",
    "Only the cut: tight pauses and the last take of each line, at platform loudness. No captions or graphics.",
    "Raw footage you will finish in an editor.",
    "Anything going straight to social, which needs captions.",
    ["raw", "cut only", "minimal"],
    [cut(0.5, 0.2), sounds("off"), mix(false)],
  ),
];

/** The caption style a built-in caption look stands for, when an item gives no name. */
const STYLE_FOR_KIND: Record<string, string> = {
  highlight: "Bold highlight",
  classic: "Clean",
  underline: "Clean",
  karaoke: "Karaoke",
  word_by_word: "One word",
};

const itemOf = (body: Record<string, unknown>, role: EditStyleItem["role"]) => {
  const items = Array.isArray(body.items) ? (body.items as EditStyleItem[]) : [];
  return items.find((item) => item && item.role === role) ?? null;
};

/**
 * The recipe a run uses for an edit style, with each item's reference looked up. `lookup`
 * finds other entries by id (saved caption styles, saved looks); built-ins need none.
 */
export function editStyleRecipe(
  entry: StyleEntry,
  lookup: (id: string) => StyleEntry | null = () => null,
): EditStyleRecipe {
  const body = entry.body ?? {};
  const settings = (role: EditStyleItem["role"]) => itemOf(body, role)?.settings ?? null;

  const captionItem = itemOf(body, "captions");
  let captionStyle: string | null = null;
  if (captionItem) {
    const named = captionItem.settings?.captionStyle;
    if (typeof named === "string") captionStyle = named;
    else if (captionItem.ref) {
      const parsed = parseId(captionItem.ref);
      if (parsed?.source === "builtin") captionStyle = STYLE_FOR_KIND[parsed.slug] ?? null;
      else captionStyle = lookup(captionItem.ref)?.name ?? null;
    }
  }

  const motionItem = itemOf(body, "motion");
  const motionRef = motionItem?.ref ? parseId(motionItem.ref) : null;
  const preset =
    motionRef?.source === "builtin" &&
    motionRef.kind === "motion_preset" &&
    getPreset(motionRef.slug)
      ? motionRef.slug
      : null;

  const gradeItem = itemOf(body, "grade");
  const gradeRef = gradeItem?.ref ? lookup(gradeItem.ref) : null;
  const gradeValues = gradeItem
    ? (gradeItem.settings ?? (gradeRef?.body.frame as Record<string, unknown> | undefined) ?? null)
    : null;

  const mixSettings = settings("mix");
  const recipe = tidyRecipe({
    cut: settings("cut"),
    captions: captionStyle === null ? null : { style: captionStyle },
    graphics: preset ? { ...motionItem!.settings, preset } : null,
    broll: settings("broll"),
    grade: gradeValues,
    sounds: settings("sounds")?.level ?? "off",
    music: mixSettings?.music === true,
    loudness: mixSettings ? mixSettings.loudness !== false : true,
  });
  return recipe;
}
