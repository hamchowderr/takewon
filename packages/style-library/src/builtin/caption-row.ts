import type { CaptionLook, CaptionLookKind, CaptionPosition } from "@takewon/automation-core";

/** One of the more caption styles (caption-styles-more.ts): its library details and its look. */
export type Row = {
  name: string;
  summary: string;
  whenToUse: string;
  tags: string[];
  look: CaptionLook;
};

const BOTTOM: CaptionPosition = "bottom_center";
export const MIDDLE: CaptionPosition = "middle_center";
export const TOP: CaptionPosition = "top_center";

/** A look with the plain parts filled in: no outline unless asked, white text, at the bottom. */
export function look(kind: CaptionLookKind, set: CaptionLook): CaptionLook {
  const filled: CaptionLook = {
    style: kind,
    line_color: "#FFFFFF",
    outline_width: 0,
    position: BOTTOM,
    ...set,
  };
  // One word at a time is drawn in the word colour, so it matches the line colour here.
  if (kind === "word_by_word" && !set.word_color) filled.word_color = filled.line_color;
  return filled;
}
