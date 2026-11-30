import {
  JOIN_SECONDS,
  JOIN_TRANSITIONS,
  type JoinTransition,
  type JoinTransitionType,
  joinTransitionOf,
} from "@takewon/step-catalog";

import { builtinId } from "../ids";
import type { StyleEntry } from "../types";

/**
 * Transitions kits. A transitions kit says how one clip turns into the next when videos
 * are joined (the Join Videos step), and which motion wipe marks a change of topic. A dip
 * fades through the brand colour, taken from the brand kit when the video runs.
 */

const JOIN_CARDS: Record<JoinTransitionType, { name: string; summary: string; tags: string[] }> = {
  cut: {
    name: "Straight Cut",
    summary: "One clip ends and the next begins, nothing in between.",
    tags: ["cut", "clean"],
  },
  crossfade: {
    name: "Crossfade",
    summary: "The next clip fades in over the last one.",
    tags: ["fade", "soft"],
  },
  dissolve: {
    name: "Dissolve",
    summary: "The next clip comes through in a fine grain.",
    tags: ["fade", "film"],
  },
  dip: {
    name: "Dip To Colour",
    summary: "Fades out to the brand colour and back in.",
    tags: ["fade", "brand colour"],
  },
  slide_left: {
    name: "Slide Left",
    summary: "The next clip slides in from the right.",
    tags: ["slide", "quick"],
  },
  slide_right: {
    name: "Slide Right",
    summary: "The next clip slides in from the left.",
    tags: ["slide", "quick"],
  },
  slide_up: {
    name: "Slide Up",
    summary: "The next clip slides up from below.",
    tags: ["slide", "vertical"],
  },
  slide_down: {
    name: "Slide Down",
    summary: "The next clip slides down from above.",
    tags: ["slide", "vertical"],
  },
  push_left: {
    name: "Cover Left",
    summary: "The next clip moves in over the last one from the right.",
    tags: ["slide", "cover"],
  },
  push_up: {
    name: "Cover Up",
    summary: "The next clip moves in over the last one from below.",
    tags: ["slide", "cover"],
  },
  reveal_left: {
    name: "Reveal Left",
    summary: "The last clip moves away to the left and shows the next.",
    tags: ["slide", "reveal"],
  },
  wipe_left: {
    name: "Wipe Left",
    summary: "A straight edge wipes the next clip in from the right.",
    tags: ["wipe", "classic"],
  },
  wipe_right: {
    name: "Wipe Right",
    summary: "A straight edge wipes the next clip in from the left.",
    tags: ["wipe", "classic"],
  },
  smooth_left: {
    name: "Soft Wipe Left",
    summary: "A soft edge wipes the next clip in from the right.",
    tags: ["wipe", "soft"],
  },
  smooth_up: {
    name: "Soft Wipe Up",
    summary: "A soft edge wipes the next clip up from below.",
    tags: ["wipe", "soft"],
  },
  whip: {
    name: "Whip",
    summary: "A fast sideways blur from one clip to the next.",
    tags: ["whip", "energy", "quick"],
  },
  zoom_through: {
    name: "Zoom Through",
    summary: "Zooms into the last clip and out into the next.",
    tags: ["zoom", "energy"],
  },
  circle_open: {
    name: "Circle Open",
    summary: "A circle opens from the middle onto the next clip.",
    tags: ["shape", "playful"],
  },
  circle_close: {
    name: "Circle Close",
    summary: "A circle closes on the last clip.",
    tags: ["shape", "playful"],
  },
  radial: {
    name: "Clock Wipe",
    summary: "A hand sweeps round like a clock to show the next clip.",
    tags: ["wipe", "playful"],
  },
  pixelate: {
    name: "Pixelate",
    summary: "The picture breaks into blocks and comes back as the next clip.",
    tags: ["digital", "glitch"],
  },
  squeeze: {
    name: "Squeeze",
    summary: "The last clip squeezes flat and the next opens out.",
    tags: ["shape", "playful"],
  },
  wind: {
    name: "Wind",
    summary: "The last clip blows away in streaks.",
    tags: ["streaks", "energy"],
  },
  slice: {
    name: "Slices",
    summary: "The next clip comes in on horizontal slices.",
    tags: ["slices", "graphic"],
  },
  fade_grey: {
    name: "Fade Through Grey",
    summary: "The colour drains out, then the next clip fades in.",
    tags: ["fade", "film", "moody"],
  },
};

/** The library id of a join transition ("whip" -> builtin:transition/join-whip). */
export const joinTransitionId = (type: JoinTransitionType) =>
  builtinId("transition", `join-${type}`);

/** Every way the Join Videos step can turn one clip into the next, as library entries. */
export const BUILTIN_JOIN_TRANSITIONS: StyleEntry[] = JOIN_TRANSITIONS.map((type) => {
  const card = JOIN_CARDS[type];
  return {
    id: joinTransitionId(type),
    kind: "transition",
    name: card.name,
    summary: card.summary,
    whenToUse:
      type === "cut"
        ? "Most joins: a cut keeps the pace and never gets in the way."
        : "Where one clip or scene turns into the next when videos are joined.",
    whenNotTo: type === "cut" ? "" : "Between every clip of a fast edit; it slows the pace.",
    group: "Joins",
    tags: ["transition", "join", ...card.tags],
    owner: { level: "builtin" },
    preview: null,
    status: "approved",
    version: 1,
    body: {
      toolkit: { type, endpoint: "/v1/video/concatenate" },
      seconds: type === "cut" ? 0 : JOIN_SECONDS.usual,
    },
  };
});

/** One kit item: a join between clips, or the motion wipe that marks a new topic. */
export interface TransitionsKitItem {
  ref: string;
  role: "join" | "section";
  settings?: { duration?: number };
}

const SECTION_WIPE = builtinId("transition", "transition");

const KITS: {
  slug: string;
  name: string;
  summary: string;
  whenToUse: string;
  tags: string[];
  join: JoinTransitionType;
  seconds?: number;
  section: boolean;
}[] = [
  {
    slug: "transitions-clean",
    name: "Clean Cuts",
    summary: "Straight cuts between clips and nothing else.",
    whenToUse: "Talking-head videos and anything where the words carry it.",
    tags: ["clean", "minimal", "cut"],
    join: "cut",
    section: false,
  },
  {
    slug: "transitions-soft",
    name: "Soft Fades",
    summary: "Half-second crossfades between clips and a wipe in the brand colour at a new topic.",
    whenToUse: "Courses, tutorials and calm brands.",
    tags: ["soft", "fade", "calm"],
    join: "crossfade",
    seconds: 0.5,
    section: true,
  },
  {
    slug: "transitions-slides",
    name: "Quick Slides",
    summary: "Each clip slides in quickly from the right.",
    whenToUse: "Lists, step-by-step videos and product round-ups.",
    tags: ["slide", "quick", "list"],
    join: "slide_left",
    seconds: 0.35,
    section: false,
  },
  {
    slug: "transitions-punchy",
    name: "Punchy Whips",
    summary: "Fast whips between clips and a wipe in the brand colour at a new topic.",
    whenToUse: "Short-form clips, hype edits and loud brands.",
    tags: ["energy", "whip", "short-form"],
    join: "whip",
    seconds: 0.25,
    section: true,
  },
  {
    slug: "transitions-brand-dip",
    name: "Dip To Brand",
    summary: "Each clip fades out to the brand colour and the next fades in from it.",
    whenToUse: "Brand films, recaps and anything that should feel on brand at every join.",
    tags: ["brand colour", "fade", "premium"],
    join: "dip",
    seconds: 0.6,
    section: false,
  },
  {
    slug: "transitions-film",
    name: "Film Dissolves",
    summary: "Slow dissolves between clips, like a documentary.",
    whenToUse: "Stories, interviews and travel videos.",
    tags: ["film", "dissolve", "story"],
    join: "dissolve",
    seconds: 0.8,
    section: false,
  },
];

/** Takewon's own transitions kits. */
export const BUILTIN_TRANSITIONS_KITS: StyleEntry[] = KITS.map((kit) => {
  const items: TransitionsKitItem[] = [
    {
      ref: joinTransitionId(kit.join),
      role: "join",
      ...(kit.seconds ? { settings: { duration: kit.seconds } } : {}),
    },
    ...(kit.section ? [{ ref: SECTION_WIPE, role: "section" as const }] : []),
  ];
  return {
    id: builtinId("kit", kit.slug),
    kind: "kit",
    kitKind: "transitions",
    name: kit.name,
    summary: kit.summary,
    whenToUse: kit.whenToUse,
    whenNotTo: "",
    group: "Transitions kits",
    tags: ["transitions", "kit", ...kit.tags],
    owner: { level: "builtin" },
    preview: null,
    status: "approved",
    version: 1,
    body: { items },
  };
});

/**
 * The transition a kit puts at every join, as the Join Videos step takes it, or null when
 * the kit has none. A dip fades through the brand colour when the brand kit has one.
 */
export function joinTransitionFromKit(
  kit: StyleEntry,
  entryOf: (id: string) => StyleEntry | null,
  brand: { color?: string } = {},
): JoinTransition | null {
  if (kit.kind !== "kit" || kit.kitKind !== "transitions") return null;
  const items = Array.isArray(kit.body.items) ? (kit.body.items as TransitionsKitItem[]) : [];
  const join = items.find((item) => item.role === "join");
  if (!join) return null;
  const toolkit = entryOf(join.ref)?.body.toolkit as
    { type?: string; endpoint?: string } | undefined;
  if (toolkit?.endpoint !== "/v1/video/concatenate") return null;
  return joinTransitionOf({
    type: toolkit.type,
    duration: join.settings?.duration,
    color: toolkit.type === "dip" ? brand.color : undefined,
  });
}

/** Whether a kit marks a change of topic with the motion wipe. */
export function kitMarksSections(kit: StyleEntry): boolean {
  const items = Array.isArray(kit.body.items) ? (kit.body.items as TransitionsKitItem[]) : [];
  return items.some((item) => item.role === "section" && item.ref === SECTION_WIPE);
}
