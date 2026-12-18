import {
  CAROUSEL_LAYOUT_IDS,
  CAROUSEL_NUMBER_MAX,
  type CarouselLayout,
  type CarouselSize,
  MAX_CAROUSEL_SLIDES,
  type Slide,
} from "@takewon/step-catalog";
import { findQuote, quoteKeys, type Word, wordKey } from "./moments";

/**
 * The Carousel From A Video step: the AI reads each video's transcript and writes a
 * carousel from what was said (a hook, the points, a call to action), then the toolkit
 * draws it in the team's brand. Like Best moments, the AI only writes from the words: each
 * slide quotes what it was made from, and a slide whose quote is not in the transcript
 * word for word is left out. A quote slide's words must be said exactly, and a number
 * slide's figure must be in what was said. The call to action comes from the step's own
 * settings, not the AI.
 */

export const CAROUSEL_FRAME_LAYOUTS: readonly CarouselLayout[] = ["frame-above", "full-bleed"];

export interface CarouselNodeSettings {
  /** Slides in all, hook and call to action included. */
  count: number;
  layout: CarouselLayout;
  size: CarouselSize;
  /** The last slide's words; empty for no last slide. */
  cta: string;
  handle: string;
  name: string;
  lookFor: string;
}

export const MIN_CAROUSEL_SLIDES = 3;
export const CAROUSEL_NODE_MAX = 12;

export const CAROUSEL_DEFAULTS: CarouselNodeSettings = {
  count: 7,
  layout: "headline",
  size: "4:5",
  cta: "Follow for more",
  handle: "",
  name: "",
  lookFor: "",
};

const text = (value: unknown, max: number, fallback: string) =>
  typeof value === "string" ? value.trim().slice(0, max) : fallback;

/** The step's settings, with anything missing or out of range set to its default. */
export function carouselNodeSettings(input: Record<string, unknown>): CarouselNodeSettings {
  const count =
    typeof input.count === "number" && Number.isFinite(input.count)
      ? Math.round(input.count)
      : CAROUSEL_DEFAULTS.count;
  return {
    count: Math.max(MIN_CAROUSEL_SLIDES, Math.min(CAROUSEL_NODE_MAX, count)),
    layout: (CAROUSEL_LAYOUT_IDS as readonly string[]).includes(input.layout as string)
      ? (input.layout as CarouselLayout)
      : CAROUSEL_DEFAULTS.layout,
    size: input.size === "1:1" ? "1:1" : "4:5",
    cta: text(input.cta, 200, CAROUSEL_DEFAULTS.cta),
    handle: text(input.handle, 60, ""),
    name: text(input.name, 60, ""),
    lookFor: text(input.lookFor, 1000, ""),
  };
}

/** What the AI is asked for, beside the transcript. */
export function carouselAsk(settings: CarouselNodeSettings) {
  return {
    // The hook and the slides between it and the call to action.
    slides: settings.count - (settings.cta ? 1 : 0),
    lookFor: settings.lookFor,
  };
}

/** One slide as the AI wrote it, before it is checked. */
export interface CarouselPick {
  kind: "hook" | "point" | "list" | "quote" | "number";
  title: string;
  body: string;
  items: string[];
  number: string;
  /** The words said that the slide was made from. */
  said: string;
}

const str = (value: unknown, max: number) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";
const KINDS = new Set(["hook", "point", "list", "quote", "number"]);

/** The slides in the AI's answer, keeping only well-formed ones, hook first. */
export function carouselPicksFrom(answer: unknown): CarouselPick[] {
  const raw = (answer ?? {}) as { hook?: unknown; slides?: unknown };
  const read = (item: unknown, kind?: CarouselPick["kind"]): CarouselPick | null => {
    const one = (item ?? {}) as Record<string, unknown>;
    const picked =
      kind ?? (KINDS.has(one.kind as string) ? (one.kind as CarouselPick["kind"]) : "point");
    const pick: CarouselPick = {
      kind: picked,
      title: str(one.title, 200),
      body: str(one.body, 500),
      items: Array.isArray(one.items)
        ? one.items
            .map((entry) => str(entry, 120))
            .filter(Boolean)
            .slice(0, 6)
        : [],
      // Never cut: a figure too long to show big becomes a text slide (carouselFromPicks).
      number: str(one.number, 200),
      said: str(one.said, 2000),
    };
    return pick.said && (pick.title || pick.items.length > 0 || pick.number) ? pick : null;
  };
  const hook = raw.hook ? read(raw.hook, "hook") : null;
  const rest = Array.isArray(raw.slides)
    ? raw.slides
        .map((item) => read(item))
        .filter((pick): pick is CarouselPick => pick !== null && pick.kind !== "hook")
    : [];
  return [...(hook ? [hook] : []), ...rest].slice(0, MAX_CAROUSEL_SLIDES * 2);
}

/** A planned slide, with where in the video it was said. */
export interface PlannedSlide extends Slide {
  /** Seconds into the video the words it was made from start; missing for the last slide. */
  at?: number;
}

const digits = (value: string) => value.replace(/[^0-9]/g, "");

// A hook not said word for word still holds when one unbroken stretch of its words was
// said: at least this share of them, and at least this many. The hook's words on the
// slide are the AI's own; what it says was said only places it in the video.
const NEAR_SHARE = 0.6;
const NEAR_MIN_WORDS = 5;

/**
 * Where most of a quote is said: the longest stretch of its words said word for word,
 * when that is long enough to count. Null when no stretch is.
 */
export function nearQuote(words: Word[], quote: string): { first: number; last: number } | null {
  const keys = quoteKeys(quote);
  const need = Math.max(NEAR_MIN_WORDS, Math.ceil(keys.length * NEAR_SHARE));
  if (keys.length < need) return null;
  // Longest run shared by the transcript and the quote, one row of the table at a time.
  let best = { length: 0, last: -1 };
  let previous = new Array<number>(keys.length + 1).fill(0);
  for (let i = 0; i < words.length; i++) {
    const spoken = wordKey(words[i]!.text);
    const current = new Array<number>(keys.length + 1).fill(0);
    for (let k = 0; k < keys.length; k++) {
      if (spoken !== keys[k]) continue;
      current[k + 1] = previous[k]! + 1;
      if (current[k + 1]! > best.length) best = { length: current[k + 1]!, last: i };
    }
    previous = current;
  }
  return best.length >= need ? { first: best.last - best.length + 1, last: best.last } : null;
}

/** Whether a slide's own words agree with the words it was made from. */
function agreesWithSaid(pick: CarouselPick, saidWords: Word[]): boolean {
  // A quote slide shows words as said, so they must be said exactly.
  if (pick.kind === "quote") return findQuote(saidWords, pick.title) !== null;
  // A number slide's figure must be one that was said.
  if (pick.kind === "number") {
    const said = digits(saidWords.map((word) => word.text).join(" "));
    return digits(pick.number) !== "" && said.includes(digits(pick.number));
  }
  if (pick.kind === "list") return pick.items.length > 0;
  return true;
}

/** The slide as drawn from a pick that holds up. */
function slideOf(pick: CarouselPick, at: number, settings: CarouselNodeSettings): PlannedSlide {
  // A figure too long to show big ("$500 to $1,000") is shown whole as a text slide.
  if (pick.kind === "number" && pick.number.length > CAROUSEL_NUMBER_MAX) {
    return { kind: "point", at, title: pick.number, ...(pick.title ? { body: pick.title } : {}) };
  }
  const slide: PlannedSlide = { kind: pick.kind, at };
  if (pick.title) slide.title = pick.title;
  if (pick.body && pick.kind !== "quote") slide.body = pick.body;
  if (pick.kind === "list") slide.items = pick.items;
  if (pick.kind === "number") slide.number = pick.number;
  if (pick.kind === "quote" && settings.name) slide.who = settings.name;
  return slide;
}

/** A slide after the hook, when it holds up against the transcript. */
function checkedSlide(
  words: Word[],
  pick: CarouselPick,
  settings: CarouselNodeSettings,
): PlannedSlide | null {
  const found = findQuote(words, pick.said);
  if (!found) return null;
  const saidWords = words.slice(found.first, found.last + 1);
  return agreesWithSaid(pick, saidWords) ? slideOf(pick, saidWords[0]!.start, settings) : null;
}

/** The hook, when what it says was said is in the transcript, word for word or nearly. */
function checkedHook(words: Word[], pick: CarouselPick): PlannedSlide | null {
  const found = findQuote(words, pick.said) ?? nearQuote(words, pick.said);
  if (!found || !pick.title) return null;
  const slide: PlannedSlide = { kind: "hook", title: pick.title, at: words[found.first]!.start };
  if (pick.body) slide.body = pick.body;
  return slide;
}

/**
 * The slides that hold up against the transcript, and how many did not. The hook goes
 * first; when the AI's hook cannot be placed in what was said, the first point that holds
 * up opens the carousel instead. The call to action from the settings goes last.
 */
export function carouselFromPicks(
  words: Word[],
  picks: CarouselPick[],
  settings: CarouselNodeSettings,
): { slides: PlannedSlide[]; dropped: number } {
  const room = settings.count - (settings.cta ? 1 : 0);
  const [first, ...others] = picks;
  const hookPick = first?.kind === "hook" ? first : null;
  let hook = hookPick ? checkedHook(words, hookPick) : null;
  let dropped = hookPick && !hook ? 1 : 0;
  const rest: PlannedSlide[] = [];
  for (const pick of hookPick ? others : picks) {
    // Without a hook, one of these slides will open the carousel, so it takes one more.
    if (rest.length >= (hook ? room - 1 : room)) break;
    const slide = pick.kind === "hook" ? null : checkedSlide(words, pick, settings);
    if (slide) rest.push(slide);
    else dropped++;
  }
  if (!hook) {
    const point = rest.findIndex((slide) => slide.kind === "point");
    if (point >= 0) hook = { ...rest.splice(point, 1)[0]!, kind: "hook" };
  }
  const kept: PlannedSlide[] = hook ? [hook, ...rest].slice(0, room) : rest;
  if (settings.cta) {
    kept.push({
      kind: "cta",
      title: settings.cta,
      ...(settings.handle ? { body: settings.handle } : {}),
    });
  }
  return { slides: kept, dropped };
}

/** Why no carousel could be made from these slides, or null when it can. */
export function carouselShortfall(slides: PlannedSlide[]): string | null {
  const written = slides.filter((slide) => slide.kind !== "cta");
  if (written.length === 0 || written[0]!.kind !== "hook") {
    return "No opening slide could be matched to what was said, so no carousel was made.";
  }
  if (written.length < 2) {
    return "Too few slides could be checked against what was said to make a carousel.";
  }
  return null;
}

/** A slide as the toolkit takes it, without where it was said. */
export function drawnSlide(slide: PlannedSlide): Slide {
  const { at: _at, ...rest } = slide;
  return rest;
}
