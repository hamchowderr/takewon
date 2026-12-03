/**
 * # The Style Library
 *
 * Every effect, style and kit Takewon can put on a video is one entry with the same shape,
 * whoever made it. Takewon's own entries are written in this package and ship with the app;
 * entries a person, team or client makes are kept in Convex (styleEntries). Steps, edit
 * styles and kits point at entries by id and never copy them, and brand values (colours,
 * fonts, logo, handles) are filled in from the brand kit when a video runs.
 *
 * The shared contract other threads build to is /mnt/project-files/style-library/
 * "Library Entry Shape.md"; keep the two in step.
 */

import type { ToolkitBlock } from "@takewon/step-catalog";

export const STYLE_KINDS = [
  "piece",
  "transition",
  "camera_move",
  "sound",
  "caption_look",
  "grade",
  "motion_preset",
  "edit_style",
  "kit",
] as const;
export type StyleKind = (typeof STYLE_KINDS)[number];

export const KIT_KINDS = [
  "caption",
  "titles",
  "transitions",
  "sound",
  "looks",
  "end_screen",
  "quote_card",
  "carousel",
  "thumbnail",
  "opening",
  "progress",
  "audiogram",
] as const;
export type KitKind = (typeof KIT_KINDS)[number];

/** Who an entry belongs to. A person's entries belong to them within one team. */
export type StyleOwner =
  | { level: "builtin" }
  | { level: "profile"; organizationId: string; userId: string }
  | { level: "team"; organizationId: string }
  | { level: "client"; organizationId: string; clientId: string };
export type OwnerLevel = StyleOwner["level"];

/** What a piece is filled with when it is placed. */
export const PIECE_INPUTS = [
  "title",
  "subtitle",
  "words",
  "number",
  "items",
  "images",
  "mask",
  "logo",
] as const;
export type PieceInput = (typeof PIECE_INPUTS)[number];

/** Work the toolkit does beside drawing: cutting out the speaker, a hand-drawn outline. */
export type PieceNeed = "cutout" | "outline" | "beat" | "audio";

export type Place = "middle" | "bottom" | "side" | "corner" | "top";

export interface Preview {
  /** A still, as a link. */
  poster?: string;
  /** A short loop, as a link. */
  video?: string;
}

export interface StyleEntry {
  /** `builtin:<kind>/<slug>` or `saved:<id>`. Never changes. */
  id: string;
  kind: StyleKind;
  /** Only for kind "kit". */
  kitKind?: KitKind;
  /** In our own words, Title Case. */
  name: string;
  /** One or two plain sentences on what it does. */
  summary: string;
  /** When it suits a video, for the agent and the page. */
  whenToUse: string;
  /** When to leave it out. Empty when there is nothing to say. */
  whenNotTo: string;
  group?: string;
  /** Lowercase words for search. */
  tags: string[];
  owner: StyleOwner;
  preview: Preview | null;
  status: "draft" | "approved";
  version: number;
  /** Settings, by kind. */
  body: Record<string, unknown>;
  /** Fonts, sounds and pictures it needs, with their licence. */
  assets?: { name: string; licence: string }[];
}

/** The settings a piece, transition or camera move holds. */
export interface PieceBody {
  /** What the toolkit draws today: its piece or camera move name. */
  toolkit: { type: string; options?: Record<string, unknown> };
  place: Place;
  /** How long it shows when nothing else is said, in seconds. */
  seconds: number;
  /** Its own sound, or null. */
  sound: string | null;
  inputs: PieceInput[];
  needs?: PieceNeed[];
  /**
   * Its own HTML, drawn by the toolkit as a block (`toolkit.type` is then "block"). Built-in
   * pieces leave it out and are drawn by the toolkit's own code.
   */
  block?: ToolkitBlock;
}
