import {
  MOTION_EXTRA_PIECES,
  MOTION_PIECES,
  type MotionPieceInfo,
  type MotionPieceType,
  OUTLINE_STYLE_LABELS,
  OUTLINE_STYLES,
  type OutlineStyle,
  ZOOM_STYLES,
  type ZoomStyle,
} from "@takewon/automation-core";

import { builtinId } from "../ids";
import type { PieceBody, PieceInput, PieceNeed, StyleEntry } from "../types";

/** The card for each piece the toolkit draws: when it fits, what fills it, what it needs. */
interface PieceCard {
  whenToUse: string;
  whenNotTo: string;
  inputs: PieceInput[];
  needs?: PieceNeed[];
  tags: string[];
}

const PIECE_CARDS: Record<MotionPieceType, PieceCard> = {
  lower_third: {
    whenToUse: "The first time someone speaks, so viewers know who they are.",
    whenNotTo: "When the speaker is already known, or in a clip under 10 seconds.",
    inputs: ["title", "subtitle"],
    tags: ["name", "speaker", "intro", "text"],
  },
  title: {
    whenToUse: "To open a video with what it is about.",
    whenNotTo: "When the first words are the hook; a title in front of them slows the start.",
    inputs: ["title", "subtitle"],
    tags: ["opening", "headline", "text"],
  },
  keyword: {
    whenToUse: "On the one word or phrase in a sentence that carries the point.",
    whenNotTo: "On every sentence; used too often it stops standing out.",
    inputs: ["words"],
    tags: ["emphasis", "text", "punchy"],
  },
  stat: {
    whenToUse: "When a number is said: money, a percentage, a count, a time.",
    whenNotTo: "For numbers that are only part of a phrase, such as a date or a list position.",
    inputs: ["number", "words"],
    tags: ["numbers", "data", "proof"],
  },
  chapter: {
    whenToUse: "Where a longer video moves to a new part.",
    whenNotTo: "In short clips with one point.",
    inputs: ["title"],
    tags: ["structure", "section", "text"],
  },
  follow: {
    whenToUse: "Near the end, to ask viewers to follow.",
    whenNotTo: "On client videos that should not carry your handle.",
    inputs: ["words", "logo"],
    tags: ["call to action", "ending", "handle"],
  },
  quote: {
    whenToUse: "For a line worth repeating, said by the speaker or a guest.",
    whenNotTo: "When the line is already on screen as captions and nothing is added.",
    inputs: ["words", "subtitle"],
    tags: ["quote", "text", "testimonial"],
  },
  transition: {
    whenToUse: "Between two parts of a video, to mark the change.",
    whenNotTo: "Between every cut; keep it for real changes of topic.",
    inputs: [],
    tags: ["wipe", "brand colour"],
  },
  logo: {
    whenToUse: "To brand a video at the start or the end.",
    whenNotTo: "When the brand kit has no logo.",
    inputs: ["logo"],
    tags: ["brand", "logo", "corner"],
  },
  big_text: {
    whenToUse: "For one strong word or two across the top, best with the speaker in front of it.",
    whenNotTo: "When the framing leaves no room above the speaker's head.",
    inputs: ["words"],
    needs: ["cutout"],
    tags: ["masthead", "magazine", "behind", "cut-out", "text"],
  },
  graph: {
    whenToUse: "When the speaker talks about growth: more sales, more views, ten times more.",
    whenNotTo: "For numbers that fall; the line only rises.",
    inputs: ["words", "items"],
    needs: ["cutout"],
    tags: ["growth", "chart", "numbers", "behind"],
  },
  doodle: {
    whenToUse: "For a playful mark over the speaker: a crown for a win, a heart for a favourite.",
    whenNotTo: "In serious or corporate videos.",
    inputs: ["words"],
    tags: ["hand-drawn", "playful", "sticker"],
  },
  checklist: {
    whenToUse: "When the speaker lists steps, tips or reasons.",
    whenNotTo: "For a list of more than six items.",
    inputs: ["items"],
    tags: ["list", "steps", "tips"],
  },
  cards: {
    whenToUse: "To show comments, questions or short reactions around the speaker.",
    whenNotTo: "When the lines are longer than a short sentence each.",
    inputs: ["items"],
    tags: ["comments", "social proof", "reactions"],
  },
  wall: {
    whenToUse: "To show many examples at once: clients, products, results.",
    whenNotTo: "With fewer than three pictures.",
    inputs: ["images"],
    needs: ["cutout"],
    tags: ["pictures", "gallery", "behind", "examples"],
  },
  phone: {
    whenToUse: "To show an app, a post or a screenshot the speaker is talking about.",
    whenNotTo: "For wide pictures; it is shaped like a phone screen.",
    inputs: ["images"],
    tags: ["screenshot", "app", "picture"],
  },
  orbit: {
    whenToUse: "For a showy moment that names several products or tools.",
    whenNotTo: "In calm or serious videos.",
    inputs: ["images"],
    needs: ["cutout"],
    tags: ["pictures", "showy", "behind"],
  },
  ransom: {
    whenToUse: "For a bold short claim, such as 100% or NO.",
    whenNotTo: "For more than a few words; it gets hard to read.",
    inputs: ["words"],
    tags: ["collage", "paper", "text", "playful"],
  },
  waveform: {
    whenToUse: "On podcasts and voice-led videos, to show sound.",
    whenNotTo: "When there are already busy graphics on screen.",
    inputs: [],
    needs: ["audio"],
    tags: ["audio", "podcast", "sound"],
  },
};

function pieceEntry(info: MotionPieceInfo): StyleEntry {
  const card = PIECE_CARDS[info.type];
  const kind = info.type === "transition" ? "transition" : "piece";
  const body: PieceBody = {
    toolkit: { type: info.type },
    place: info.place,
    seconds: info.seconds,
    sound: info.sound,
    inputs: card.inputs,
    ...(card.needs ? { needs: card.needs } : {}),
  };
  return {
    id: builtinId(kind, info.type),
    kind,
    name: titleCase(info.title),
    summary: info.description,
    whenToUse: card.whenToUse,
    whenNotTo: card.whenNotTo,
    group: "Motion graphics",
    tags: card.tags,
    owner: { level: "builtin" },
    preview: null,
    status: "approved",
    version: 1,
    body: { ...body },
  };
}

const OUTLINE_CARDS: Record<OutlineStyle, { summary: string; whenToUse: string; tags: string[] }> =
  {
    sketch: {
      summary: "A thin hand-drawn line that wobbles around the speaker, a little away from them.",
      whenToUse: "To make the speaker stand out in a playful, made-by-hand video.",
      tags: ["outline", "hand-drawn", "cut-out", "playful"],
    },
    sticker: {
      summary: "A thick white ring around the speaker, like a sticker.",
      whenToUse: "For a bold, cut-out look, often with a new background.",
      tags: ["outline", "sticker", "cut-out", "bold"],
    },
  };

function outlineEntry(style: OutlineStyle): StyleEntry {
  const card = OUTLINE_CARDS[style];
  const body: PieceBody = {
    toolkit: { type: "outline", options: { style } },
    place: "middle",
    seconds: 3,
    sound: null,
    inputs: ["mask"],
    needs: ["cutout", "outline"],
  };
  return {
    id: builtinId("piece", `outline-${style}`),
    kind: "piece",
    name: `Speaker Outline: ${titleCase(OUTLINE_STYLE_LABELS[style])}`,
    summary: card.summary,
    whenToUse: card.whenToUse,
    whenNotTo: "When the speaker fills the whole frame; the line has nowhere to go.",
    group: "Motion graphics",
    tags: card.tags,
    owner: { level: "builtin" },
    preview: null,
    status: "approved",
    version: 1,
    body: { ...body },
  };
}

const MOVE_CARDS: Record<
  ZoomStyle,
  { name: string; summary: string; whenToUse: string; needs?: PieceNeed[]; image?: boolean }
> = {
  punch: {
    name: "Punch In",
    summary: "A quick push in on the speaker.",
    whenToUse: "On a key line, to add energy without a cut.",
  },
  through: {
    name: "Push Through",
    summary: "A fast push into the speaker's face with a blur, ending on a cut.",
    whenToUse: "To jump from one part to the next with energy.",
  },
  dolly: {
    name: "Room Push",
    summary: "The room moves in behind the speaker while they stay the same size.",
    whenToUse: "For a cinematic moment on a strong line.",
    needs: ["cutout"],
  },
  pop: {
    name: "Pop Out",
    summary: "The video shrinks to a card and the speaker pops out over its top edge.",
    whenToUse: "For a playful beat, such as a reveal or a punchline.",
    needs: ["cutout"],
  },
  inset: {
    name: "Speaker Over A Picture",
    summary: "The speaker, smaller, stands in front of a picture such as an app screen.",
    whenToUse: "When the speaker explains something on screen.",
    needs: ["cutout"],
    image: true,
  },
  paper: {
    name: "Paper Collage",
    summary: "The speaker as a cut-out sticker on paper.",
    whenToUse: "For a crafty, collage look on a light moment.",
    needs: ["cutout"],
  },
  pullout: {
    name: "Pull Out To A Card",
    summary: "The camera pulls back to show the video as a card on a picture.",
    whenToUse: "To place the video in a scene, such as a phone or a desk.",
    image: true,
  },
};

function moveEntry(style: ZoomStyle): StyleEntry {
  const card = MOVE_CARDS[style];
  const body: PieceBody = {
    toolkit: { type: "zoom", options: { style } },
    place: "middle",
    seconds: 1.2,
    sound: null,
    inputs: card.image ? ["images"] : [],
    ...(card.needs ? { needs: card.needs } : {}),
  };
  return {
    id: builtinId("camera_move", style),
    kind: "camera_move",
    name: card.name,
    summary: card.summary,
    whenToUse: card.whenToUse,
    whenNotTo: "Several times in a row; one move every few seconds at most.",
    group: "Camera moves",
    tags: ["camera", "zoom", ...(card.needs ? ["cut-out"] : [])],
    owner: { level: "builtin" },
    preview: null,
    status: "approved",
    version: 1,
    body: { ...body },
  };
}

/** "Name lower third" becomes "Name Lower Third". */
export function titleCase(words: string): string {
  return words.replace(
    /(^|[\s-])([a-z])/g,
    (_, gap: string, letter: string) => gap + letter.toUpperCase(),
  );
}

export const BUILTIN_PIECES: StyleEntry[] = [
  ...[...MOTION_PIECES, ...MOTION_EXTRA_PIECES].map(pieceEntry),
  ...OUTLINE_STYLES.map(outlineEntry),
];

export const BUILTIN_CAMERA_MOVES: StyleEntry[] = ZOOM_STYLES.map(moveEntry);
