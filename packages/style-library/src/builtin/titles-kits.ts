import {
  type DesignedPieceType,
  type MotionSetup,
  TITLE_DESIGNS,
  TITLE_PIECE_TYPES,
  type TitleDesigns,
  type TitlePieceType,
} from "@takewon/automation-core";

import { builtinId } from "../ids";
import type { PieceBody, StyleEntry } from "../types";

/**
 * Titles kits. A titles kit says how a brand's lower thirds, opening titles and chapter
 * cards are laid out: one design for each, drawn by the toolkit's motion graphics. The kit
 * holds layout only; the accent colour, text colour and font come from the brand kit when
 * the video runs, so one kit suits many brands.
 */

const PIECE_NAMES: Record<TitlePieceType, string> = {
  lower_third: "Lower third",
  title: "Title",
  chapter: "Chapter card",
};

/** What each design looks like, for the library card. */
const DESIGN_CARDS: {
  [K in TitlePieceType]: Record<
    (typeof TITLE_DESIGNS)[K][number],
    { name: string; summary: string; tags: string[] }
  >;
} = {
  lower_third: {
    bar: {
      name: "Name Over A Bar",
      summary: "The name over a line in the brand colour, the role on a small tag.",
      tags: ["bold", "classic"],
    },
    box: {
      name: "Name On A Box",
      summary: "The name on a box in the brand colour, the role on a dark strip under it.",
      tags: ["box", "bold"],
    },
    line: {
      name: "Side Line",
      summary: "A line in the brand colour down the left of the name and role.",
      tags: ["minimal", "clean"],
    },
    pill: {
      name: "Pill",
      summary: "Name and role on a dark rounded pill.",
      tags: ["soft", "rounded", "modern"],
    },
    news: {
      name: "News Strip",
      summary: "A dark strip across the frame with a line of brand colour on top.",
      tags: ["news", "strip", "wide"],
    },
  },
  title: {
    stack: {
      name: "Stacked Title",
      summary: "A small line on a tag over a big title.",
      tags: ["bold", "classic"],
    },
    box: {
      name: "Boxed Title",
      summary: "The title on a box in the brand colour.",
      tags: ["box", "bold"],
    },
    outline: {
      name: "Hollow Title",
      summary: "Big hollow letters with only their outline drawn.",
      tags: ["outline", "graphic"],
    },
    underline: {
      name: "Underlined Title",
      summary: "The title with a thick line of brand colour under it.",
      tags: ["clean", "underline"],
    },
    frame: {
      name: "Framed Title",
      summary: "Lines of brand colour above and below the title.",
      tags: ["editorial", "frame"],
    },
  },
  chapter: {
    band: {
      name: "Chapter Band",
      summary: "A band of brand colour across the frame with the chapter name.",
      tags: ["bold", "band"],
    },
    corner: {
      name: "Chapter Corner",
      summary: "A small card of brand colour low on the left.",
      tags: ["small", "quiet"],
    },
    line: {
      name: "Chapter Line",
      summary: "The chapter name over a thin line of brand colour.",
      tags: ["minimal", "clean"],
    },
  },
};

/** The library id of one design ("lower_third", "box" -> builtin:piece/lower_third-box). */
export const titleDesignId = (type: DesignedPieceType, design: string) =>
  builtinId("piece", `${type}-${design}`);

/** Every design of lower thirds, titles and chapters, as library entries. */
export const BUILTIN_TITLE_DESIGNS: StyleEntry[] = TITLE_PIECE_TYPES.flatMap((type) =>
  (TITLE_DESIGNS[type] as readonly string[]).map((design): StyleEntry => {
    const card = (
      DESIGN_CARDS[type] as Record<string, { name: string; summary: string; tags: string[] }>
    )[design]!;
    const body: PieceBody = {
      toolkit: { type, options: { design } },
      place: type === "lower_third" ? "bottom" : "middle",
      seconds: type === "lower_third" ? 4 : type === "title" ? 2.8 : 2.4,
      sound: null,
      inputs: ["title", "subtitle"],
    };
    return {
      id: titleDesignId(type, design),
      kind: "piece",
      name: card.name,
      summary: card.summary,
      whenToUse:
        type === "lower_third"
          ? "To name a speaker the first time they talk."
          : type === "title"
            ? "To open a video with what it is about."
            : "Where a longer video moves to a new part.",
      whenNotTo: "",
      group: "Title designs",
      tags: ["titles", PIECE_NAMES[type].toLowerCase(), ...card.tags],
      owner: { level: "builtin" },
      preview: null,
      status: "approved",
      version: 1,
      body: { ...body },
    };
  }),
);

/** One kit item: the design a piece type gets. */
export interface TitlesKitItem {
  ref: string;
  role: TitlePieceType;
}

const KITS: {
  slug: string;
  name: string;
  summary: string;
  whenToUse: string;
  tags: string[];
  designs: Required<Pick<TitleDesigns, TitlePieceType>>;
}[] = [
  {
    slug: "titles-bold",
    name: "Bold Titles",
    summary:
      "Names on a box, titles on a box and a full band for chapters, all in the brand colour.",
    whenToUse: "Short-form clips and loud, confident brands.",
    tags: ["bold", "box", "short-form"],
    designs: { lower_third: "box", title: "box", chapter: "band" },
  },
  {
    slug: "titles-clean",
    name: "Clean Titles",
    summary: "A side line for names, an underline for titles and a thin line for chapters.",
    whenToUse: "Calm talking-head videos, courses and corporate brands.",
    tags: ["clean", "minimal", "calm"],
    designs: { lower_third: "line", title: "underline", chapter: "line" },
  },
  {
    slug: "titles-editorial",
    name: "Editorial Titles",
    summary: "A soft pill for names, framed titles and a small corner card for chapters.",
    whenToUse: "Interviews, features and premium brands.",
    tags: ["editorial", "premium", "soft"],
    designs: { lower_third: "pill", title: "frame", chapter: "corner" },
  },
  {
    slug: "titles-news",
    name: "News Titles",
    summary: "A news strip for names, stacked titles and a full band for chapters.",
    whenToUse: "Explainers, commentary and news-style videos.",
    tags: ["news", "explainer"],
    designs: { lower_third: "news", title: "stack", chapter: "band" },
  },
  {
    slug: "titles-graphic",
    name: "Graphic Titles",
    summary: "Names on a box, hollow titles and a small corner card for chapters.",
    whenToUse: "Design-led brands, launches and promos.",
    tags: ["graphic", "outline", "launch"],
    designs: { lower_third: "box", title: "outline", chapter: "corner" },
  },
];

/** Takewon's own titles kits. */
export const BUILTIN_TITLES_KITS: StyleEntry[] = KITS.map((kit) => ({
  id: builtinId("kit", kit.slug),
  kind: "kit",
  kitKind: "titles",
  name: kit.name,
  summary: kit.summary,
  whenToUse: kit.whenToUse,
  whenNotTo: "",
  group: "Titles kits",
  tags: ["titles", "lower thirds", "kit", ...kit.tags],
  owner: { level: "builtin" },
  preview: null,
  status: "approved",
  version: 1,
  body: {
    items: TITLE_PIECE_TYPES.map((type): TitlesKitItem => ({
      ref: titleDesignId(type, kit.designs[type]),
      role: type,
    })),
  },
}));

/**
 * A team's Motion setup with a titles kit applied: each piece type the kit names gets that
 * design. `entryOf` finds a library entry by id (built-in or saved); an item it cannot find,
 * or one that is not a design of that piece type, is skipped.
 */
export function withTitlesKit(
  setup: MotionSetup,
  kit: StyleEntry,
  entryOf: (id: string) => StyleEntry | null,
): MotionSetup {
  if (kit.kind !== "kit" || kit.kitKind !== "titles") return setup;
  const items = Array.isArray(kit.body.items) ? (kit.body.items as TitlesKitItem[]) : [];
  const designs: Record<string, string> = { ...setup.style.designs };
  for (const item of items) {
    if (!TITLE_PIECE_TYPES.includes(item.role)) continue;
    const toolkit = entryOf(item.ref)?.body.toolkit as
      { type?: string; options?: { design?: string } } | undefined;
    const design = toolkit?.options?.design;
    if (toolkit?.type !== item.role || !design) continue;
    if (!(TITLE_DESIGNS[item.role] as readonly string[]).includes(design)) continue;
    designs[item.role] = design;
  }
  return { ...setup, style: { ...setup.style, designs: designs as TitleDesigns } };
}
