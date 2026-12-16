/**
 * Motion graphics and sound effects: the pieces the toolkit can draw (its /v1/video/motion),
 * the preset styles a team picks from, the team's Motion settings, and the plain rules
 * that place pieces and sounds on a video from its transcript with no AI.
 *
 * The toolkit draws each piece with plain CSS in HyperFrames and lays it over the video,
 * then mixes the sounds in. Nothing here calls a model: when a team adds "Plan motion
 * graphics" to an automation, the AI's plan is used instead of these rules (aiPlan on the
 * plan step's run step).
 */
import type { ToolkitSound } from "@takewon/step-catalog";

import {
  BUSY_LABELS,
  DESIGNED_PIECE_TYPES,
  type DesignedPieceType,
  ENDING_LABELS,
  ENDINGS,
  LOOK_LABELS,
  MOTION_BUSY,
  MOTION_LOOKS,
  MOTION_PIECE_TYPES,
  type MotionBusy,
  type MotionPieceType,
  type MotionSound,
  OPENING_LABELS,
  OPENINGS,
  pieceInfo,
  SOUND_LEVEL_LABELS,
  SOUND_LEVELS,
  type SoundLevel,
  tidySoundSet,
  tidyTitleDesigns,
  type TitleDesigns,
} from "./motion-pieces";
import { DEFAULT_PRESET, getPreset, type MotionStyle } from "./motion-presets";

/** The team's Motion settings. */
export interface MotionSetup {
  /** The preset picked, which the style started from. */
  preset: string;
  style: MotionStyle;
  /** Who usually talks, for the name lower third. Empty skips it. */
  hostName: string;
  hostRole: string;
  /** The handle the follow card shows, such as @yourchannel. Empty skips it. */
  handle: string;
  /** The small line under the handle. */
  callToAction: string;
  /** Plain-language rules the AI plan follows, one per line. */
  notes: string;
}

export const NO_MOTION_SETUP: MotionSetup = {
  preset: DEFAULT_PRESET,
  style: getPreset(DEFAULT_PRESET)!.style,
  hostName: "",
  hostRole: "",
  handle: "",
  callToAction: "Follow for more",
  notes: "",
};

export const MAX_MOTION_NOTES = 2000;

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
  list.includes(value as T) ? (value as T) : fallback;

/** A team's Motion settings checked and tidied, or what is wrong with them. */
export function tidyMotionSetup(
  input: Omit<Partial<MotionSetup>, "style"> & { style?: Partial<MotionStyle> },
): { ok: true; setup: MotionSetup } | { ok: false; message: string } {
  const base = getPreset(input.preset);
  if (!base) return { ok: false, message: "Pick one of the preset styles." };
  const style: Partial<MotionStyle> = input.style ?? {};
  const pieces = [...new Set(style.pieces ?? base.style.pieces)].filter((piece) =>
    MOTION_PIECE_TYPES.includes(piece),
  );
  const text = (value: unknown, most: number, name: string) => {
    const tidy = typeof value === "string" ? value.trim() : "";
    if (tidy.length > most) throw new Error(`Keep the ${name} under ${most} characters.`);
    return tidy;
  };
  try {
    const handle = text(input.handle, 60, "handle");
    return {
      ok: true,
      setup: {
        preset: base.id,
        style: {
          look: oneOf(MOTION_LOOKS, style.look, base.style.look),
          busy: oneOf(MOTION_BUSY, style.busy, base.style.busy),
          pieces,
          opening: oneOf(OPENINGS, style.opening, base.style.opening),
          ending: oneOf(ENDINGS, style.ending, base.style.ending),
          sound: oneOf(SOUND_LEVELS, style.sound, base.style.sound),
          showsUnsaid:
            typeof style.showsUnsaid === "boolean" ? style.showsUnsaid : base.style.showsUnsaid,
          ...(tidyTitleDesigns(style.designs) ? { designs: tidyTitleDesigns(style.designs) } : {}),
          ...(tidySoundSet(style.soundSet) ? { soundSet: tidySoundSet(style.soundSet) } : {}),
        },
        hostName: text(input.hostName, 60, "name"),
        hostRole: text(input.hostRole, 60, "role"),
        handle: handle && !handle.startsWith("@") && !handle.includes(" ") ? `@${handle}` : handle,
        callToAction: text(input.callToAction, 60, "line under the handle"),
        notes: text(input.notes, MAX_MOTION_NOTES, "notes"),
      },
    };
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
}

/**
 * The setup a step uses: the team's, or with another preset's style when the step picks
 * one ("team" or empty keeps the team's).
 */
export function motionSetupFor(team: MotionSetup, presetId: unknown): MotionSetup {
  const picked = getPreset(presetId);
  if (!picked || picked.id === team.preset) return team;
  // Another preset's style, still in the team's title designs and sounds (they come from its kits).
  const { designs, soundSet } = team.style;
  return {
    ...team,
    preset: picked.id,
    style: { ...picked.style, ...(designs ? { designs } : {}), ...(soundSet ? { soundSet } : {}) },
  };
}

/** The setup as a short text for a model or the agent. */
export function motionSetupText(setup: MotionSetup): string {
  const presetName = getPreset(setup.preset)?.name ?? setup.preset;
  const lines = [
    `Motion graphics style: ${presetName} (${LOOK_LABELS[setup.style.look]} look, ${BUSY_LABELS[setup.style.busy].toLowerCase()}).`,
    `Pieces used: ${setup.style.pieces.map((type) => pieceInfo(type).title).join(", ") || "none"}.`,
    `Opening: ${OPENING_LABELS[setup.style.opening]}. Ending: ${ENDING_LABELS[setup.style.ending]}. Sound effects: ${SOUND_LEVEL_LABELS[setup.style.sound]}.`,
  ];
  if (setup.hostName)
    lines.push(`Usual speaker: ${setup.hostName}${setup.hostRole ? `, ${setup.hostRole}` : ""}.`);
  if (setup.handle) lines.push(`Follow card handle: ${setup.handle}.`);
  if (setup.notes) lines.push(`Style notes:\n${setup.notes}`);
  return lines.join("\n");
}

// ---------------------------------------------------------------------------------------
// Placing pieces and sounds by rules (no AI)

export interface PlacedPiece {
  type: MotionPieceType;
  start: number;
  duration: number;
  title?: string;
  subtitle?: string;
  image?: string;
  /** A sound other than the piece's own, or null for none. Left out: the piece's own. */
  sound?: MotionSound | null;
  /** "behind" draws it between the background and the speaker. Left out: in front. */
  layer?: "front" | "behind";
  /** The lines of a tick list, or the labels along a graph. */
  items?: string[];
  /** The doodle's shape. */
  shape?: DoodleShape;
  /** Pictures for a photo wall, a phone or orbiting pictures (links). */
  images?: string[];
  /** Big words: a tall serif masthead (left out) or chrome letters. */
  look?: "masthead" | "glass";
}

export const DOODLE_SHAPES = ["crown", "star", "heart", "arrow", "burst", "circle"] as const;
export type DoodleShape = (typeof DOODLE_SHAPES)[number];

export const OUTLINE_STYLES = ["sketch", "sticker"] as const;
export type OutlineStyle = (typeof OUTLINE_STYLES)[number];
export const OUTLINE_STYLE_LABELS: Record<OutlineStyle, string> = {
  sketch: "Hand-drawn line",
  sticker: "Sticker",
};

/** An outline around the speaker, from and to, in seconds. */
export interface PlacedOutline {
  start: number;
  duration: number;
  /** A hand-drawn line (the toolkit's default) or a thick sticker ring. */
  style?: OutlineStyle;
  color?: string;
}

/** The camera moves the toolkit makes (its zooms). */
export const ZOOM_STYLES = [
  "punch",
  "through",
  "dolly",
  "pop",
  "inset",
  "paper",
  "pullout",
] as const;
export type ZoomStyle = (typeof ZOOM_STYLES)[number];
/** The moves the step's punch-ins can use; the rest need a picture or change the whole frame. */
export const PUNCH_STYLES = ["punch", "through", "dolly"] as const;
export type PunchStyle = (typeof PUNCH_STYLES)[number];
export const PUNCH_STYLE_LABELS: Record<PunchStyle, string> = {
  punch: "Punch in",
  through: "Push through with a blur",
  dolly: "Room pushes in behind you",
};

/** A camera move on the picture. */
export interface PlacedZoom {
  start: number;
  duration: number;
  scale: number;
  /** Left out: a punch-in. */
  style?: ZoomStyle;
  /** The picture an inset or pull-out sits on. */
  image?: string;
}

/**
 * Speaker effects: short moments the toolkit draws with FFmpeg from the speaker's cut-out
 * (its "speaker" list, services/v1/video/motion/speaker_fx.py). They are drawn first, so
 * pieces, outlines and camera moves go on top.
 */
export const SPEAKER_EFFECT_STYLES = ["echo", "focus", "lineup", "layers", "double"] as const;
export type SpeakerEffectStyle = (typeof SPEAKER_EFFECT_STYLES)[number];

export interface SpeakerEffectInfo {
  style: SpeakerEffectStyle;
  title: string;
  description: string;
  /** Seconds it shows for when nothing else is said. */
  seconds: number;
  /** What it takes besides its time: a colour, how many copies, a picture. */
  inputs: ("color" | "count" | "image" | "mask")[];
  /** Always true: every speaker effect needs the speaker cut out. */
  needsCutout: true;
  tags: string[];
  /** What a preview draws. */
  sample: Record<string, unknown>;
}

/** Matches the toolkit's speaker effects. */
export const SPEAKER_EFFECTS: SpeakerEffectInfo[] = [
  {
    style: "echo",
    title: "Echo Heads",
    description:
      "Tinted copies of your head and shoulders fan out to both sides, one after another, while the room dims.",
    seconds: 2.5,
    inputs: ["mask", "color", "count"],
    needsCutout: true,
    tags: ["cut-out", "copies", "emphasis", "hook"],
    sample: { style: "echo", start: 0.5, duration: 2.5, count: 4 },
  },
  {
    style: "focus",
    title: "Focus Pull",
    description:
      "The room goes soft while you stay sharp, like a camera pulling focus onto you. Can also run the other way.",
    seconds: 2.5,
    inputs: ["mask"],
    needsCutout: true,
    tags: ["cut-out", "camera", "focus", "subtle"],
    sample: { style: "focus", start: 0.5, duration: 2.5 },
  },
  {
    style: "lineup",
    title: "Lineup",
    description:
      "Smaller copies of you slide out to both sides, each a beat behind the last, like a row of clones.",
    seconds: 2.5,
    inputs: ["mask", "count"],
    needsCutout: true,
    tags: ["cut-out", "copies", "playful"],
    sample: { style: "lineup", start: 0.5, duration: 2.5, count: 4 },
  },
  {
    style: "layers",
    title: "Pane Split",
    description:
      "The shot comes apart into layers: the room drops back as a card, glass panes with pale copies of you hang between, and you stay in front.",
    seconds: 3,
    inputs: ["mask", "color"],
    needsCutout: true,
    tags: ["cut-out", "depth", "reveal"],
    sample: { style: "layers", start: 0.5, duration: 3 },
  },
  {
    style: "double",
    title: "Overlay Silhouette",
    description:
      "A double exposure: you on a plain colour, your face your own, with a picture showing through you from the chin down.",
    seconds: 3,
    inputs: ["mask", "color", "image"],
    needsCutout: true,
    tags: ["cut-out", "picture", "cinematic", "story"],
    sample: { style: "double", start: 0.5, duration: 3 },
  },
];

export const speakerEffectInfo = (style: SpeakerEffectStyle): SpeakerEffectInfo =>
  SPEAKER_EFFECTS.find((effect) => effect.style === style)!;

/** A speaker effect on the video. */
export interface PlacedSpeakerEffect {
  style: SpeakerEffectStyle;
  start: number;
  duration: number;
  color?: string;
  count?: number;
  /** A picture a double exposure shows through the speaker. */
  image?: string;
}

export interface PlacedSound {
  sound: MotionSound;
  at: number;
  volume?: number;
}

export interface MotionPlan {
  pieces: PlacedPiece[];
  sounds: PlacedSound[];
  outlines?: PlacedOutline[];
  zooms?: PlacedZoom[];
  speaker?: PlacedSpeakerEffect[];
}

/** Seconds kept between two pieces of the same kind, by how busy the style is. */
export const BUSY_GAP: Record<MotionBusy, number> = { light: 25, medium: 12, busy: 6 };

/** How loud sound effects are, by level. */
export const SOUND_VOLUME: Record<SoundLevel, number> = { off: 0, light: 0.55, heavy: 1 };

const round2 = (value: number) => Math.round(value * 100) / 100;

/** The design a team's style gives a piece of this type, if any. */
const designOf = (
  designs: TitleDesigns | undefined,
  piece: Pick<PlacedPiece, "type" | "start">,
) => {
  if (!designs || !(DESIGNED_PIECE_TYPES as string[]).includes(piece.type)) return undefined;
  const design = designs[piece.type as DesignedPieceType];
  // A sting is only for the opening logo; a logo later on keeps the toolkit's own design.
  return design === "sting" && piece.start > 0.5 ? undefined : design;
};

/** The toolkit request (/v1/video/motion) that lays a plan over one video. */
export function motionRequest(
  url: string,
  plan: MotionPlan,
  setup: MotionSetup,
  brand: { color?: string; font?: string },
  options: { level?: SoundLevel; pieceSounds?: boolean } = {},
): Record<string, unknown> {
  const level = options.level ?? setup.style.sound;
  const style: Record<string, string> = { look: setup.style.look };
  if (brand.color && /^#[0-9a-f]{6}$/i.test(brand.color)) style.accent = brand.color;
  if (brand.font && /^[A-Za-z0-9 ._-]{1,60}$/.test(brand.font)) style.font = brand.font;
  // A sound kit swaps each sound, including the one a piece brings when it names none.
  const swaps = setup.style.soundSet ?? {};
  const swap = (sound: MotionSound): MotionSound | ToolkitSound => swaps[sound] ?? sound;
  const pieceSounds = options.pieceSounds ?? true;
  const pieceSound = (piece: PlacedPiece) => {
    if (piece.sound === null) return { sound: null };
    if (piece.sound !== undefined) return { sound: swap(piece.sound) };
    const usual = pieceSounds ? pieceInfo(piece.type)?.sound : null;
    return usual && swaps[usual] ? { sound: swaps[usual] } : {};
  };
  return {
    video_url: url,
    pieces: plan.pieces.map((piece) => ({
      type: piece.type,
      start: piece.start,
      duration: piece.duration,
      ...(piece.title ? { title: piece.title.slice(0, 200) } : {}),
      ...(piece.subtitle ? { subtitle: piece.subtitle.slice(0, 200) } : {}),
      ...(piece.image ? { image: piece.image } : {}),
      ...pieceSound(piece),
      ...(piece.layer === "behind" ? { layer: "behind" } : {}),
      ...(piece.items?.length
        ? { items: piece.items.slice(0, 6).map((item) => item.slice(0, 60)) }
        : {}),
      ...(piece.shape ? { shape: piece.shape } : {}),
      ...(designOf(setup.style.designs, piece)
        ? { design: designOf(setup.style.designs, piece) }
        : {}),
    })),
    sounds: plan.sounds.map((one) => (swaps[one.sound] ? { ...one, sound: swap(one.sound) } : one)),
    ...(plan.outlines?.length ? { outlines: plan.outlines } : {}),
    ...(plan.zooms?.length ? { zooms: plan.zooms } : {}),
    ...(plan.speaker?.length ? { speaker: plan.speaker } : {}),
    style,
    sound_volume: SOUND_VOLUME[level],
    piece_sounds: pieceSounds,
  };
}

/** What a motion step placed on one video, kept on its run step for later steps to read. */
export interface PlacedOnSource {
  source: string;
  items: { start: number; end: number; kind: string }[];
}

export function placedFrom(source: string, plan: MotionPlan): PlacedOnSource {
  return {
    source,
    items: plan.pieces.map((piece) => ({
      start: piece.start,
      end: round2(piece.start + piece.duration),
      kind: piece.type,
    })),
  };
}
