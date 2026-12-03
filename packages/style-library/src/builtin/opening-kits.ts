import { type MotionOpening, type MotionSetup, TITLE_DESIGNS } from "@takewon/automation-core";

import { builtinId } from "../ids";
import type { PieceBody, StyleEntry } from "../types";
import { titleDesignId } from "./titles-kits";

/**
 * Openings kits. An openings kit says how a video starts: on a short logo sting, the logo
 * big over the first seconds, a title card, the logo small in the corner, or straight into
 * the words. The logo, colours and title font come from the brand kit when the video runs.
 */

const LOGO_CARDS: Record<
  (typeof TITLE_DESIGNS)["logo"][number],
  { name: string; summary: string; tags: string[] }
> = {
  corner: {
    name: "Corner Logo",
    summary: "The logo small in the top corner.",
    tags: ["corner", "small", "watermark"],
  },
  sting: {
    name: "Logo Sting",
    summary:
      "The video opens on the logo alone over a dark frame, with a line in the brand colour under it.",
    tags: ["sting", "intro", "opening", "bold"],
  },
  center: {
    name: "Big Centre Logo",
    summary: "The logo big in the middle of the frame, over the video.",
    tags: ["centre", "big", "intro"],
  },
};

/** The logo's designs, as library entries. */
export const BUILTIN_LOGO_DESIGNS: StyleEntry[] = TITLE_DESIGNS.logo.map((design) => {
  const card = LOGO_CARDS[design];
  const body: PieceBody = {
    toolkit: { type: "logo", options: { design } },
    place: design === "corner" ? "corner" : "middle",
    seconds: design === "sting" ? 2.2 : 3,
    sound: "ding",
    inputs: ["logo"],
  };
  return {
    id: titleDesignId("logo", design),
    kind: "piece",
    name: card.name,
    summary: card.summary,
    whenToUse:
      design === "corner"
        ? "To brand a video at the start or the end."
        : "To open a video on the brand.",
    whenNotTo: "When the brand kit has no logo.",
    group: "Logo designs",
    tags: ["logo", "brand", ...card.tags],
    owner: { level: "builtin" },
    preview: null,
    status: "approved",
    version: 1,
    body: { ...body },
  };
});

/** One kit item: how the video opens, and the logo's design when it opens on the logo. */
export type OpeningKitItem =
  | { ref: string; role: "logo" }
  | { ref: string; role: "opening"; settings: { opening: MotionOpening } };

const OPENING_PIECE = { title: builtinId("piece", "title"), logo: builtinId("piece", "logo") };

const KITS: {
  slug: string;
  name: string;
  summary: string;
  whenToUse: string;
  tags: string[];
  opening: MotionOpening;
  logo?: (typeof TITLE_DESIGNS)["logo"][number];
}[] = [
  {
    slug: "open-logo-sting",
    name: "Logo Sting",
    summary: "Two seconds on the logo alone before the video starts.",
    whenToUse: "Brand channels, series and longer videos where people know the brand.",
    tags: ["sting", "intro", "brand"],
    opening: "logo",
    logo: "sting",
  },
  {
    slug: "open-big-logo",
    name: "Big Logo Open",
    summary: "The logo big in the middle over the first seconds, while the video plays.",
    whenToUse: "Launches and promos that should feel branded from the first frame.",
    tags: ["logo", "intro", "promo"],
    opening: "logo",
    logo: "center",
  },
  {
    slug: "open-corner-logo",
    name: "Corner Logo Open",
    summary: "The logo small in the corner for the first seconds.",
    whenToUse: "Client and company videos that should carry the brand without a pause.",
    tags: ["logo", "corner", "quiet"],
    opening: "logo",
    logo: "corner",
  },
  {
    slug: "open-title",
    name: "Title Opening",
    summary: "A title card with what the video is about, laid out by the titles kit.",
    whenToUse: "Tutorials, explainers and longer videos.",
    tags: ["title", "intro"],
    opening: "title",
  },
  {
    slug: "open-cold",
    name: "Cold Open",
    summary: "Straight into the first words, nothing before them.",
    whenToUse: "Short-form clips where the hook has to land in the first second.",
    tags: ["hook", "short-form", "none"],
    opening: "none",
  },
];

/** Takewon's own openings kits. */
export const BUILTIN_OPENING_KITS: StyleEntry[] = KITS.map((kit) => {
  const items: OpeningKitItem[] = [
    {
      ref: kit.opening === "title" ? OPENING_PIECE.title : OPENING_PIECE.logo,
      role: "opening",
      settings: { opening: kit.opening },
    },
    ...(kit.logo ? [{ ref: titleDesignId("logo", kit.logo), role: "logo" as const }] : []),
  ];
  return {
    id: builtinId("kit", kit.slug),
    kind: "kit",
    kitKind: "opening",
    name: kit.name,
    summary: kit.summary,
    whenToUse: kit.whenToUse,
    whenNotTo: kit.opening === "none" ? "" : kit.logo ? "When the brand kit has no logo." : "",
    group: "Openings kits",
    tags: ["opening", "intro", "kit", ...kit.tags],
    owner: { level: "builtin" },
    preview: null,
    status: "approved",
    version: 1,
    body: { items },
  };
});

/** A team's Motion setup with an openings kit applied: how it opens, and the logo's design. */
export function withOpeningKit(
  setup: MotionSetup,
  kit: StyleEntry,
  entryOf: (id: string) => StyleEntry | null,
): MotionSetup {
  if (kit.kind !== "kit" || kit.kitKind !== "opening") return setup;
  const items = Array.isArray(kit.body.items) ? (kit.body.items as OpeningKitItem[]) : [];
  const opening = items.find((item) => item.role === "opening");
  const chosen = opening && "settings" in opening ? opening.settings.opening : undefined;
  if (!chosen || !["title", "logo", "none"].includes(chosen)) return setup;
  const style = { ...setup.style, opening: chosen };
  const logo = items.find((item) => item.role === "logo");
  const toolkit = logo
    ? (entryOf(logo.ref)?.body.toolkit as
        { type?: string; options?: { design?: string } } | undefined)
    : undefined;
  const design = toolkit?.type === "logo" ? toolkit.options?.design : undefined;
  if (design && (TITLE_DESIGNS.logo as readonly string[]).includes(design)) {
    style.designs = { ...style.designs, logo: design as (typeof TITLE_DESIGNS)["logo"][number] };
  } else if (style.designs?.logo) {
    const rest = { ...style.designs };
    delete rest.logo;
    style.designs = rest;
  }
  return { ...setup, style };
}
