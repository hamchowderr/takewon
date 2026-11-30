import { type MotionSetup, TITLE_DESIGNS } from "@takewon/automation-core";

import { builtinId } from "../ids";
import type { KitKind, PieceBody, StyleEntry } from "../types";
import { titleDesignId } from "./titles-kits";

/**
 * End screen and quote kits. An end screen kit says how the follow card at the end of a
 * video looks (a card, a pill, or the whole frame as an end screen); a quote kit says how
 * a quote said in the video is drawn. Handles, the line under them and the colours come
 * from the brand kit when the video runs.
 */

type EndPiece = "follow" | "quote";

const DESIGN_CARDS: {
  [K in EndPiece]: Record<
    (typeof TITLE_DESIGNS)[K][number],
    { name: string; summary: string; tags: string[] }
  >;
} = {
  follow: {
    card: {
      name: "Follow Card",
      summary: "A white card low in the frame with the handle and a Follow button.",
      tags: ["card", "clean"],
    },
    dark: {
      name: "Dark Follow Card",
      summary: "The same card in dark, with the button in the brand colour.",
      tags: ["card", "dark"],
    },
    pill: {
      name: "Follow Pill",
      summary: "A small rounded pill with the handle and the button, nothing else.",
      tags: ["pill", "small", "quiet"],
    },
    full: {
      name: "Full End Screen",
      summary:
        "The whole frame goes dark with the handle, a line and the button big in the middle.",
      tags: ["end screen", "full", "bold"],
    },
  },
  quote: {
    card: {
      name: "Quote Card",
      summary: "The quote on a dark box with a quote mark in the brand colour.",
      tags: ["card", "dark"],
    },
    big: {
      name: "Big Serif Quote",
      summary: "Large serif words with a big quote mark and no box.",
      tags: ["serif", "editorial", "big"],
    },
    accent: {
      name: "Brand Box Quote",
      summary: "The quote on a box in the brand colour.",
      tags: ["box", "brand colour", "bold"],
    },
    line: {
      name: "Side Line Quote",
      summary: "A line in the brand colour down the left of the words, no box.",
      tags: ["minimal", "clean", "line"],
    },
  },
};

const designEntry = (type: EndPiece, design: string): StyleEntry => {
  const card = (
    DESIGN_CARDS[type] as Record<string, { name: string; summary: string; tags: string[] }>
  )[design]!;
  const body: PieceBody = {
    toolkit: { type, options: { design } },
    place: type === "follow" ? (design === "full" ? "middle" : "bottom") : "middle",
    seconds: type === "follow" ? 4 : 4.5,
    sound: type === "follow" ? "pop" : "thud",
    inputs: type === "follow" ? ["title", "subtitle"] : ["words", "subtitle"],
  };
  return {
    id: titleDesignId(type, design),
    kind: "piece",
    name: card.name,
    summary: card.summary,
    whenToUse:
      type === "follow"
        ? "At the end of a video, to ask viewers to follow."
        : "For a line worth repeating, said by the speaker or a guest.",
    whenNotTo: type === "follow" ? "On client videos that should not carry your handle." : "",
    group: type === "follow" ? "End screen designs" : "Quote designs",
    tags: [type === "follow" ? "end screen" : "quote", ...card.tags],
    owner: { level: "builtin" },
    preview: null,
    status: "approved",
    version: 1,
    body: { ...body },
  };
};

/** Every design of follow cards and quotes, as library entries. */
export const BUILTIN_END_DESIGNS: StyleEntry[] = (["follow", "quote"] as const).flatMap((type) =>
  (TITLE_DESIGNS[type] as readonly string[]).map((design) => designEntry(type, design)),
);

/** One kit item: the design the follow card or the quote gets. */
export interface EndKitItem {
  ref: string;
  role: EndPiece;
}

const kitEntry = (
  kitKind: KitKind,
  role: EndPiece,
  kit: {
    slug: string;
    name: string;
    summary: string;
    whenToUse: string;
    tags: string[];
    design: string;
  },
): StyleEntry => ({
  id: builtinId("kit", kit.slug),
  kind: "kit",
  kitKind,
  name: kit.name,
  summary: kit.summary,
  whenToUse: kit.whenToUse,
  whenNotTo: "",
  group: kitKind === "end_screen" ? "End screen kits" : "Quote kits",
  tags: [kitKind === "end_screen" ? "end screen" : "quote", "kit", ...kit.tags],
  owner: { level: "builtin" },
  preview: null,
  status: "approved",
  version: 1,
  body: { items: [{ ref: titleDesignId(role, kit.design), role }] satisfies EndKitItem[] },
});

/** Takewon's own end screen kits. */
export const BUILTIN_END_SCREEN_KITS: StyleEntry[] = [
  {
    slug: "end-clean-card",
    name: "Clean Follow Card",
    summary: "A white follow card low in the frame for the last few seconds.",
    whenToUse: "Most short clips; it asks for the follow without covering the speaker.",
    tags: ["card", "clean", "short-form"],
    design: "card",
  },
  {
    slug: "end-dark-card",
    name: "Dark Follow Card",
    summary: "A dark follow card with the button in the brand colour.",
    whenToUse: "Dark or moody videos where a white card would glare.",
    tags: ["card", "dark"],
    design: "dark",
  },
  {
    slug: "end-pill",
    name: "Quiet Follow Pill",
    summary: "A small pill with the handle and a button, and nothing else.",
    whenToUse: "Calm videos, courses and brands that keep the ask small.",
    tags: ["pill", "quiet", "minimal"],
    design: "pill",
  },
  {
    slug: "end-full-screen",
    name: "Full End Screen",
    summary: "The video ends on a dark screen with the handle, the line under it and a big button.",
    whenToUse: "Promos and launches where the ask is the point of the ending.",
    tags: ["end screen", "full", "bold", "cta"],
    design: "full",
  },
  {
    slug: "end-youtube",
    name: "YouTube Ending",
    summary:
      "A small follow pill that leaves most of the frame free, so YouTube's own end screen buttons have room.",
    whenToUse: "Long videos on YouTube that use its end screen links.",
    tags: ["youtube", "long-form", "pill"],
    design: "pill",
  },
].map((kit) => kitEntry("end_screen", "follow", kit));

/** Takewon's own quote kits. */
export const BUILTIN_QUOTE_KITS: StyleEntry[] = [
  {
    slug: "quotes-dark-card",
    name: "Dark Quote Cards",
    summary: "Quotes on a dark box with a quote mark in the brand colour.",
    whenToUse: "Interviews and podcasts; easy to read on any picture.",
    tags: ["card", "dark", "interview"],
    design: "card",
  },
  {
    slug: "quotes-big-serif",
    name: "Big Serif Quotes",
    summary: "Large serif quotes with a big quote mark and no box.",
    whenToUse: "Premium, editorial and thought-leadership videos.",
    tags: ["serif", "editorial", "premium"],
    design: "big",
  },
  {
    slug: "quotes-brand-box",
    name: "Brand Box Quotes",
    summary: "Quotes on a box in the brand colour.",
    whenToUse: "Loud brands and testimonials that should stand out.",
    tags: ["brand colour", "bold", "testimonial"],
    design: "accent",
  },
  {
    slug: "quotes-side-line",
    name: "Side Line Quotes",
    summary: "Quotes with a line in the brand colour down the left, no box.",
    whenToUse: "Clean, minimal brands and calm talking-head videos.",
    tags: ["minimal", "clean"],
    design: "line",
  },
].map((kit) => kitEntry("quote_card", "quote", kit));

/**
 * A team's Motion setup with an end screen or quote kit applied: the follow card or the
 * quote gets the kit's design, and the piece is switched on (an end screen kit ends on the
 * follow card; a quote kit adds quotes to the pieces used). Anything else is left as it is.
 */
export function withEndKit(
  setup: MotionSetup,
  kit: StyleEntry,
  entryOf: (id: string) => StyleEntry | null,
): MotionSetup {
  const role: EndPiece | null =
    kit.kind === "kit" && kit.kitKind === "end_screen"
      ? "follow"
      : kit.kind === "kit" && kit.kitKind === "quote_card"
        ? "quote"
        : null;
  if (!role) return setup;
  const items = Array.isArray(kit.body.items) ? (kit.body.items as EndKitItem[]) : [];
  const item = items.find((one) => one.role === role);
  const toolkit = item
    ? (entryOf(item.ref)?.body.toolkit as
        { type?: string; options?: { design?: string } } | undefined)
    : undefined;
  const design = toolkit?.options?.design;
  if (
    toolkit?.type !== role ||
    !design ||
    !(TITLE_DESIGNS[role] as readonly string[]).includes(design)
  ) {
    return setup;
  }
  const style = { ...setup.style, designs: { ...setup.style.designs, [role]: design } };
  if (role === "follow") style.ending = "follow";
  else if (!style.pieces.includes("quote")) style.pieces = [...style.pieces, "quote"];
  return { ...setup, style: style as MotionSetup["style"] };
}
