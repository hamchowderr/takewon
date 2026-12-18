import { z } from "zod";
import { defineStep, StepSetupError, type StepDefinition } from "./define";

/**
 * Carousels: a few slides to swipe through on Instagram, or one PDF to post as a LinkedIn
 * document. The toolkit draws each slide in its browser, in the team's colours and font,
 * and hands back a PNG for each slide and one PDF of them all (/v1/image/carousel in
 * Chowderr's toolkit fork, docs/image/carousel.md there).
 *
 * The slides are written as plain text, one slide a block, so a person, the agent and the
 * AI step that writes them from a video all hand over the same thing (see `readSlides`).
 */

export const CAROUSEL_STEP = "image-carousel";
export const CAROUSEL_ENDPOINT = "/v1/image/carousel";
export const MAX_CAROUSEL_SLIDES = 20;

/** The kinds of slide the toolkit draws. */
export const SLIDE_KINDS = ["hook", "point", "list", "quote", "number", "cta"] as const;
export type SlideKind = (typeof SLIDE_KINDS)[number];

/** The six layouts, as the toolkit names them, with what a person reads. */
export const CAROUSEL_LAYOUTS = [
  {
    id: "headline",
    title: "Headline",
    description: "Big bold words on your brand colour. Reads from across the room.",
  },
  {
    id: "frame-above",
    title: "Frame Above",
    description: "A picture or frame from the video on top, the words underneath.",
  },
  {
    id: "full-bleed",
    title: "Full Bleed",
    description: "The picture fills the slide, with tall capital words over a soft shade.",
  },
  {
    id: "notebook",
    title: "Notebook",
    description: "Ruled paper and a friendly rounded font, like notes from a lesson.",
  },
  {
    id: "magazine",
    title: "Magazine",
    description: "A serif headline and a thin rule, like a page from a magazine.",
  },
  {
    id: "minimal-dark",
    title: "Minimal Dark",
    description: "Light words on near black, with your colour as the only accent.",
  },
] as const;
export type CarouselLayout = (typeof CAROUSEL_LAYOUTS)[number]["id"];
export const CAROUSEL_LAYOUT_IDS = CAROUSEL_LAYOUTS.map((one) => one.id) as [
  CarouselLayout,
  ...CarouselLayout[],
];

/** Where each layout sits in the Style Library: kind "kit", for carousels. */
export const carouselLibraryId = (layout: CarouselLayout) => `builtin:kit/carousel-${layout}`;

/** Instagram's tall 4:5 (1080 by 1350), or square. LinkedIn takes the PDF of either. */
export const CAROUSEL_SIZES = {
  "4:5": { width: 1080, height: 1350, title: "Tall 4:5 (1080 by 1350)" },
  "1:1": { width: 1080, height: 1080, title: "Square (1080 by 1080)" },
} as const;
export type CarouselSize = keyof typeof CAROUSEL_SIZES;

/** One slide, in the fields the toolkit takes. */
export interface Slide {
  kind: SlideKind;
  title?: string;
  body?: string;
  items?: string[];
  number?: string;
  who?: string;
  image?: string;
}

/** The longest figure a number slide shows big; the toolkit refuses a longer one. */
export const CAROUSEL_NUMBER_MAX = 12;

// The toolkit's limits on each field (routes/v1/image/carousel.py there).
const LIMITS = {
  title: 200,
  body: 500,
  item: 120,
  items: 6,
  number: CAROUSEL_NUMBER_MAX,
  who: 80,
} as const;

const PREFIXES: Record<string, SlideKind> = {
  hook: "hook",
  point: "point",
  list: "list",
  quote: "quote",
  number: "number",
  stat: "number",
  cta: "cta",
  "call to action": "cta",
};
const PREFIX = /^(hook|point|list|quote|number|stat|cta|call to action)\s*:\s*(.*)$/i;
const PICTURE = /^(?:picture|image|photo)\s*:\s*(\S+)\s*$/i;
const ITEM = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/;
const WHO = /^\s*(?:—|–|--)\s*(.+)$/;

/**
 * Reads slides written as plain text: one slide a block, with a blank line between blocks
 * (or a line of three dashes, when a slide needs a blank line of its own). In each block:
 * - The first line is the slide's title. It can start with what the slide is: "Hook:",
 *   "Point:", "List:", "Quote:", "Number:" (or "Stat:") or "CTA:".
 * - Lines starting with "- " (or "1. ") are the points of a list.
 * - On a quote, a line starting with "— " says who said it.
 * - On a number, the first line is the number ("Number: 73%"), the next one its title.
 * - "Picture: <link>" puts a picture on the slide.
 * - Any other lines are the body.
 * With no kind given, the first slide is the hook, a slide with points is a list, and the
 * rest are points.
 */
export function readSlides(text: string): Slide[] {
  const normalised = text.replace(/\r\n?/g, "\n").trim();
  if (!normalised) return [];
  const blocks = (
    /^\s*---\s*$/m.test(normalised) ? normalised.split(/^\s*---\s*$/m) : normalised.split(/\n\s*\n/)
  )
    .map((block) => block.split("\n").map((line) => line.trim()))
    .map((lines) => lines.filter((line) => line !== ""))
    .filter((lines) => lines.length > 0);
  return blocks.map((lines, index) => readBlock(lines, index));
}

/** A slide part way through being read: what it is so far, and the lines not yet placed. */
type Reading = {
  slide: Slide;
  kind: SlideKind | null;
  body: string[];
  items: string[];
  titleTaken: boolean;
};

/** A block's first line: its kind when it says one ("Quote: …"), and its title or number. */
function startBlock(firstLine: string): Reading {
  const prefixed = PREFIX.exec(firstLine);
  const kind = prefixed ? PREFIXES[prefixed[1]!.toLowerCase()]! : null;
  const first = prefixed ? prefixed[2]!.trim() : firstLine;
  const slide: Slide = { kind: kind ?? "point" };
  if (kind === "number") slide.number = first;
  else if (first) slide.title = first;
  return { slide, kind, body: [], items: [], titleTaken: kind !== "number" && Boolean(first) };
}

/** One more line of a block: a picture, who said a quote, a point, the title, or words. */
function readLine(reading: Reading, line: string): void {
  const picture = PICTURE.exec(line);
  if (picture) {
    reading.slide.image = picture[1];
    return;
  }
  const who = WHO.exec(line);
  if (who && (reading.kind === "quote" || reading.kind === null)) {
    reading.slide.who = who[1]!.trim();
    reading.kind = "quote";
    return;
  }
  const item = ITEM.exec(line);
  if (item && reading.kind !== "quote") {
    reading.items.push(item[1]!.trim());
    return;
  }
  if (reading.titleTaken) {
    reading.body.push(line);
    return;
  }
  reading.slide.title = line;
  reading.titleTaken = true;
}

function readBlock(lines: string[], index: number): Slide {
  const reading = startBlock(lines[0]!);
  for (const line of lines.slice(1)) readLine(reading, line);
  const { slide, body, items } = reading;
  const kind = reading.kind ?? (items.length > 0 ? "list" : index === 0 ? "hook" : "point");
  slide.kind = kind;
  if (body.length > 0) slide.body = body.join(" ");
  if (items.length > 0) slide.items = items;
  // A quote's words are its title, without the quote marks the toolkit draws itself.
  if (kind === "quote" && slide.title) slide.title = slide.title.replace(/^["“”']+|["“”']+$/g, "");
  return slide;
}

const SLIDE_LABELS: Record<SlideKind, string> = {
  hook: "Hook",
  point: "Point",
  list: "List",
  quote: "Quote",
  number: "Number",
  cta: "CTA",
};

/** Whether a slide reads as its kind with no label: a first hook, a list, a later point. */
function readsPlain(slide: Slide, index: number): boolean {
  const hasItems = (slide.items?.length ?? 0) > 0;
  if (slide.kind === "hook") return index === 0;
  if (slide.kind === "list") return hasItems;
  return slide.kind === "point" && index > 0 && !hasItems;
}

/** A slide's first lines: its label and title, or a number and what it counts. */
function headLines(slide: Slide, index: number, title: string | undefined): string[] {
  if (slide.kind === "number") {
    const number = `Number: ${slide.number ?? ""}`.trim();
    return title ? [number, title] : [number];
  }
  if (readsPlain(slide, index) && title) return [title];
  return [`${SLIDE_LABELS[slide.kind]}: ${title ?? ""}`.trim()];
}

/** One slide as the text `readBlock` reads. */
function slideText(slide: Slide, index: number): string {
  // A slide with no title is read with its first words as the title, so they move up.
  const title = slide.title ?? (slide.kind === "number" ? undefined : slide.body);
  const body = slide.title || slide.kind === "number" ? slide.body : undefined;
  const lines = headLines(slide, index, title);
  if (slide.kind === "quote" && slide.who) lines.push(`— ${slide.who}`);
  if (body) lines.push(body);
  for (const item of slide.items ?? []) lines.push(`- ${item}`);
  if (slide.image) lines.push(`Picture: ${slide.image}`);
  return lines.join("\n");
}

/** Slides back as the text `readSlides` reads, so they can be edited and drawn again. */
export function slidesText(slides: Slide[]): string {
  return slides.map(slideText).join("\n\n");
}

/**
 * What is wrong with these slides, in plain words, or null when the toolkit can draw them.
 * The toolkit says the same, but saying it before the job is sent saves a trip.
 */
export function slidesProblem(slides: Slide[]): string | null {
  if (slides.length === 0) return "Write at least one slide.";
  if (slides.length > MAX_CAROUSEL_SLIDES) {
    return `A carousel has at most ${MAX_CAROUSEL_SLIDES} slides; this one has ${slides.length}.`;
  }
  for (const [at, slide] of slides.entries()) {
    const n = at + 1;
    if (slide.kind === "number" && !slide.number) return `Slide ${n} is a number with no number.`;
    if (slide.kind === "list" && !slide.items?.length) {
      return `Slide ${n} is a list with no points. Start each point with "- ".`;
    }
    if (!slide.title && !slide.body && !slide.items?.length && !slide.number) {
      return `Slide ${n} has no words.`;
    }
    if ((slide.title?.length ?? 0) > LIMITS.title) {
      return `Slide ${n}'s title is ${slide.title!.length} letters long; keep it under ${LIMITS.title}.`;
    }
    if ((slide.body?.length ?? 0) > LIMITS.body) {
      return `Slide ${n}'s words are ${slide.body!.length} letters long; keep them under ${LIMITS.body}.`;
    }
    if ((slide.items?.length ?? 0) > LIMITS.items) {
      return `Slide ${n} has ${slide.items!.length} points; a slide holds ${LIMITS.items} at most.`;
    }
    const long = slide.items?.find((item) => item.length > LIMITS.item);
    if (long)
      return `A point on slide ${n} is ${long.length} letters long; keep it under ${LIMITS.item}.`;
    if ((slide.number?.length ?? 0) > LIMITS.number) {
      return `Slide ${n}'s number is too long; keep it to ${LIMITS.number} letters, such as "73%".`;
    }
    if ((slide.who?.length ?? 0) > LIMITS.who) return `Who said slide ${n}'s quote is too long.`;
    if (slide.image && !/^https?:\/\/\S+$/.test(slide.image)) {
      return `Slide ${n}'s picture is not a link that starts with https://.`;
    }
  }
  return null;
}

// Colour names a team may have saved as its brand colour, as the hex the toolkit takes.
const NAMED_COLOURS: Record<string, string> = {
  black: "#000000",
  white: "#FFFFFF",
  red: "#E5383B",
  orange: "#F77F00",
  yellow: "#FFCC00",
  gold: "#D4A017",
  green: "#2A9D8F",
  lime: "#80B918",
  teal: "#118AB2",
  blue: "#1D4ED8",
  navy: "#14213D",
  purple: "#7B2CBF",
  violet: "#8338EC",
  pink: "#FF4D8D",
  magenta: "#D81B60",
  brown: "#7F5539",
  grey: "#6B7280",
  gray: "#6B7280",
  silver: "#C0C0C0",
};

/** A colour as the toolkit takes it (#RRGGBB), or undefined when it is not one. */
export function carouselColour(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9A-Fa-f]{8}$/.test(trimmed)) return trimmed.slice(0, 7).toUpperCase();
  return NAMED_COLOURS[trimmed.toLowerCase()];
}

const fontName = (value: unknown) =>
  typeof value === "string" && /^[A-Za-z0-9 ._-]{1,60}$/.test(value.trim())
    ? value.trim()
    : undefined;
const link = (value: unknown) =>
  typeof value === "string" && /^https?:\/\/\S+$/.test(value.trim()) ? value.trim() : undefined;
const words = (value: unknown, max: number) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;

/** The settings of a Make A Carousel step (and of a carousel drawn from a video). */
export interface CarouselSettings {
  slides: string;
  layout: CarouselLayout;
  size: CarouselSize;
  primary?: string;
  accent?: string;
  background?: string;
  text_color?: string;
  heading_font?: string;
  body_font?: string;
  logo?: string;
  headshot?: string;
  name?: string;
  handle?: string;
  footer?: boolean;
  numbers?: boolean;
  progress?: boolean;
  swipe?: boolean;
}

/** The toolkit's request for these settings. Throws a StepSetupError the person can fix. */
export function carouselRequest(settings: CarouselSettings): Record<string, unknown> {
  const slides = readSlides(settings.slides);
  const problem = slidesProblem(slides);
  if (problem) throw new StepSetupError(problem);
  const brand = Object.fromEntries(
    Object.entries({
      primary: carouselColour(settings.primary),
      accent: carouselColour(settings.accent),
      background: carouselColour(settings.background),
      text: carouselColour(settings.text_color),
      heading_font: fontName(settings.heading_font),
      body_font: fontName(settings.body_font),
      logo: link(settings.logo),
      headshot: link(settings.headshot),
      name: words(settings.name, 60),
      handle: words(settings.handle, 60),
    }).filter(([, value]) => value !== undefined),
  );
  const show = Object.fromEntries(
    Object.entries({
      footer: settings.footer,
      numbers: settings.numbers,
      progress: settings.progress,
      swipe: settings.swipe,
    }).filter(([, value]) => typeof value === "boolean"),
  );
  return {
    slides,
    layout: settings.layout,
    size: settings.size,
    ...(Object.keys(brand).length > 0 ? { brand } : {}),
    ...(Object.keys(show).length > 0 ? { show } : {}),
    // The zip holds every slide, so they can be downloaded at once.
    formats: ["png", "pdf", "zip"],
  };
}

const colour = z
  .string()
  .regex(/^[A-Za-z]+$|^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/)
  .describe("A colour name such as white, or a hex value such as #FFCC00");
const fileLink = (what: string) => z.string().url().describe(what);

const carouselInput = z.object({
  slides: z
    .string()
    .min(1)
    .max(12_000)
    .describe(
      'The slides, one a block with a blank line between. First line is the title; it can start with Hook:, Point:, List:, Quote:, Number: or CTA:. Lines starting with "- " are a list. "Picture: <link>" adds a picture.',
    )
    .meta({ title: "Slides" }),
  layout: z
    .enum(CAROUSEL_LAYOUT_IDS)
    .default("headline")
    .describe(
      "How the slides look: headline, frame-above, full-bleed, notebook, magazine or minimal-dark",
    ),
  size: z
    .enum(["4:5", "1:1"])
    .default("4:5")
    .describe("4:5 is Instagram's tall 1080 by 1350; 1:1 is square"),
  primary: colour.optional().describe("Your main colour; your brand colour when left empty"),
  accent: colour.optional().describe("A second colour for small touches"),
  background: colour.optional().describe("The slide colour, for layouts on a plain colour"),
  text_color: colour.optional().describe("The colour of the words"),
  heading_font: z
    .string()
    .regex(/^[A-Za-z0-9 ._-]{1,80}$/)
    .optional()
    .describe("The font for titles; your brand font when left empty"),
  body_font: z
    .string()
    .regex(/^[A-Za-z0-9 ._-]{1,80}$/)
    .optional()
    .describe("The font for the rest of the words"),
  logo: fileLink(
    "Your logo, on the foot of each slide; your brand logo when left empty",
  ).optional(),
  headshot: fileLink("A round photo of you, on the foot of each slide").optional(),
  name: z.string().max(60).optional().describe("Your name, on the foot of each slide"),
  handle: z.string().max(60).optional().describe('Your handle, such as "@anaruiz"'),
  footer: z.boolean().default(true).describe("Show your name, logo and handle at the foot"),
  numbers: z.boolean().default(true).describe("Show the slide number, such as 2/7"),
  progress: z.boolean().default(true).describe("Show a bar for how far through the slides are"),
  swipe: z.boolean().default(true).describe('Show "Swipe" on the first slide'),
});

export const makeCarousel = defineStep({
  id: CAROUSEL_STEP,
  category: "image",
  title: "Make A Carousel",
  description:
    "Draws slides to swipe through, in your colours, font and logo: a PNG for each slide for Instagram (1080 by 1350, or square) and one PDF of them all for a LinkedIn document post. Write the slides as text, one a block: a hook, points, a list, a quote, a number and a call to action. Long words are made smaller to fit; a slide that still cannot fit is refused, naming it.",
  endpoint: CAROUSEL_ENDPOINT,
  method: "POST",
  output: "files",
  primaryInput: null,
  askFirst: ["slides"],
  brandInputs: { primary: "color", heading_font: "font", logo: "logo" },
  input: carouselInput,
  toRequest: (b) => carouselRequest(b as CarouselSettings),
}) as unknown as StepDefinition;

/** The slides of a carousel job, from the settings it was sent with. Empty when none. */
export function slidesOfJob(input: unknown): Slide[] {
  const text = (input as { slides?: unknown } | null)?.slides;
  return typeof text === "string" ? readSlides(text) : [];
}

/**
 * Which part of a carousel a file the toolkit made is: 1, 2, … for slides, 0 for the PDF,
 * -1 for the zip of every slide. Null for any other file.
 */
export function carouselPage(link: string): number | null {
  const path = (() => {
    try {
      return new URL(link).pathname;
    } catch {
      return link;
    }
  })();
  if (/carousel\.pdf$/i.test(path)) return 0;
  if (/slides\.zip$/i.test(path)) return -1;
  const slide = /slide-(\d{1,3})\.png$/i.exec(path);
  return slide ? Number(slide[1]) : null;
}
