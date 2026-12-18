import { getPreset, type LookProposal } from "@takewon/automation-core";

import { EDIT_PARTS, type EditStyleBody, type EditStyleItem } from "./builtin/edit_styles";
import { parseId } from "./ids";

/**
 * # Drafting an edit style
 *
 * A new edit style is made from plain choices: how tight the cut is, which captions, which
 * motion style, how much B-Roll, the grade, the sounds and the music. The agent fills them
 * in from what a person describes, and Copy Its Look fills them in from a video it studied.
 * Either way the choices are checked here and turned into the same body a built-in style
 * has, so a drafted style runs exactly like one of Takewon's own. It waits as a draft until
 * a person approves it. Brand values never go in: the brand kit fills them at run time.
 */

export const EDIT_PACES = ["gentle", "normal", "tight", "tightest"] as const;
export type EditPace = (typeof EDIT_PACES)[number];

/** The pause a cut keeps at most, and the pause left in, for each pace (as the built-ins use). */
const PACE_CUTS: Record<EditPace, [number, number]> = {
  gentle: [1, 0.4],
  normal: [0.6, 0.25],
  tight: [0.45, 0.15],
  tightest: [0.3, 0.1],
};

export const EDIT_BROLL = ["none", "light", "medium", "busy"] as const;
export type EditBroll = (typeof EDIT_BROLL)[number];

export const EDIT_SOUNDS = ["off", "light", "heavy"] as const;
export type EditSounds = (typeof EDIT_SOUNDS)[number];

/** Takewon's own caption styles an edit style can name. */
export const EDIT_CAPTION_STYLES = ["Clean", "Bold highlight", "Karaoke", "One word"] as const;

/** Captions left out, or the team's own caption style for each video. */
export const NO_CAPTIONS = "none";
export const TEAM_CAPTIONS = "team";

export const EDIT_SHAPES = ["vertical", "wide", "square"] as const;

export interface EditStyleDraft {
  name: string;
  summary: string;
  whenToUse: string;
  whenNotTo?: string;
  tags?: string[];
  /** What it is filmed for, such as "Sit-down" or "Phone". It groups the style on the page. */
  filmed?: string;
  pace?: EditPace;
  /** "none", "team", one of EDIT_CAPTION_STYLES, or one of the team's caption styles by name. */
  captions?: string;
  /** A motion style: its id ("bold-hook" or "builtin:motion_preset/bold-hook"), or "none". */
  graphics?: string;
  /** Graphics planned by AI on the words said, rather than by plain rules. */
  plan?: boolean;
  /** Big words behind the speaker (needs the speaker cut out). */
  behind?: boolean;
  /** A punch-in on the speaker as each graphic lands. */
  punchIns?: boolean;
  broll?: EditBroll;
  brollLook?: "full" | "window";
  grade?: Partial<Record<"brightness" | "contrast" | "saturation" | "warmth", number>>;
  sounds?: EditSounds;
  music?: boolean;
  /** Shapes it suits; none means any. */
  shapes?: (typeof EDIT_SHAPES)[number][];
}

/** What is saved for a drafted edit style that passes. */
export interface CheckedEditStyle {
  kind: "edit_style";
  name: string;
  summary: string;
  whenToUse: string;
  whenNotTo: string;
  tags: string[];
  body: EditStyleBody;
}

export type EditStyleCheck = { ok: true; draft: CheckedEditStyle } | { ok: false; reason: string };

const said = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const clamp = (value: unknown, low: number, high: number, plain: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.round(Math.min(high, Math.max(low, value)) * 100) / 100
    : plain;

/** How tight a cut is, from how long the shots of a video last. Unknown is normal. */
export function paceFromShots(shotSeconds: number | null | undefined): EditPace {
  if (!shotSeconds || shotSeconds <= 0) return "normal";
  if (shotSeconds <= 2) return "tightest";
  if (shotSeconds <= 3.5) return "tight";
  if (shotSeconds <= 7) return "normal";
  return "gentle";
}

/** The motion style an id names, as its bare id, or null. */
function presetOf(value: string): string | null {
  const parsed = parseId(value);
  const id = parsed?.source === "builtin" && parsed.kind === "motion_preset" ? parsed.slug : value;
  return getPreset(id) ? id : null;
}

/** The parts a choice adds to the style, or why the choice is refused. */
type Parts = EditStyleItem[] | { reason: string };

/** The captions part: left out, the team's own, one of Takewon's, or one of the team's by name. */
function captionParts(value: unknown, captionStyles: readonly string[]): Parts {
  const captions = said(value) || TEAM_CAPTIONS;
  const named = captions.toLowerCase();
  if (named === NO_CAPTIONS) return [];
  if (named === TEAM_CAPTIONS) return [EDIT_PARTS.captions("")];
  const builtin = EDIT_CAPTION_STYLES.find((one) => one.toLowerCase() === named);
  if (builtin) return [EDIT_PARTS.captions(builtin)];
  const own = captionStyles.find((one) => one.toLowerCase() === named);
  if (own) return [{ role: "captions", settings: { captionStyle: own } }];
  const theirs = captionStyles.length ? `, or one of the team's: ${captionStyles.join(", ")}` : "";
  return {
    reason: `"${captions}" is not a caption style. Use none, team, ${EDIT_CAPTION_STYLES.join(", ")}${theirs}.`,
  };
}

/** The motion part, from a motion style's id, or none. */
function motionParts(input: EditStyleDraft): Parts {
  const graphics = said(input.graphics);
  if (!graphics || graphics.toLowerCase() === "none") return [];
  const preset = presetOf(graphics);
  if (!preset) {
    return {
      reason: `"${graphics}" is not a motion style. search_styles with kind motion_preset lists them.`,
    };
  }
  const options = {
    plan: input.plan === true,
    behind: input.behind === true,
    punchIns: input.punchIns === true,
  };
  return [EDIT_PARTS.motion(preset, options)];
}

/** The B-Roll part, or none. */
function brollParts(input: EditStyleDraft): Parts {
  const broll = input.broll ?? "none";
  if (!EDIT_BROLL.includes(broll)) {
    return { reason: `Pick how much B-Roll: ${EDIT_BROLL.join(", ")}.` };
  }
  if (broll === "none") return [];
  return [EDIT_PARTS.broll(broll, input.brollLook === "window" ? "window" : "full")];
}

/** The colour grade, kept in range; a grade that changes nothing is left out. */
function gradeParts(grade: EditStyleDraft["grade"]): EditStyleItem[] {
  if (!grade) return [];
  const values = {
    brightness: clamp(grade.brightness, -0.3, 0.3, 0),
    contrast: clamp(grade.contrast, 0.6, 1.6, 1),
    saturation: clamp(grade.saturation, 0, 2, 1),
    warmth: clamp(grade.warmth, -1, 1, 0),
  };
  const plain =
    values.brightness === 0 &&
    values.contrast === 1 &&
    values.saturation === 1 &&
    values.warmth === 0;
  return plain ? [] : [EDIT_PARTS.grade(values)];
}

/** The sounds and the music mix. */
function soundParts(input: EditStyleDraft): Parts {
  const sounds = input.sounds ?? "off";
  if (!EDIT_SOUNDS.includes(sounds)) {
    return { reason: `Pick a sound level: ${EDIT_SOUNDS.join(", ")}.` };
  }
  return [EDIT_PARTS.sounds(sounds), EDIT_PARTS.mix(input.music === true)];
}

/** Its name, summary and when to use it, or why one is missing or too long. */
function wordsOf(
  input: EditStyleDraft,
): { name: string; summary: string; whenToUse: string } | { reason: string } {
  const name = said(input.name);
  if (!name || name.length > 60) return { reason: "Give it a name of 60 letters or fewer." };
  const summary = said(input.summary);
  if (!summary || summary.length > 300) {
    return { reason: "Say what it does in a sentence or two (300 letters or fewer)." };
  }
  const whenToUse = said(input.whenToUse);
  if (!whenToUse || whenToUse.length > 300) {
    return { reason: "Say when to use it (300 letters or fewer)." };
  }
  return { name, summary, whenToUse };
}

/** Its tags: "edit style", what it is filmed for, then its own, lower case, at most 12. */
function tagsOf(filmed: string, own: readonly string[] = []): string[] {
  const all = ["edit style", filmed.toLowerCase(), ...own].map((tag) => said(tag).toLowerCase());
  return [...new Set(all)].filter((tag) => tag && tag.length <= 30).slice(0, 12);
}

/**
 * Checks an edit style the agent described or Copy Its Look made, and puts it in the shape a
 * saved entry keeps. `captionStyles` are the team's own caption styles, by name.
 */
export function checkEditStyleDraft(
  input: EditStyleDraft,
  captionStyles: readonly string[] = [],
): EditStyleCheck {
  const words = wordsOf(input);
  if ("reason" in words) return { ok: false, reason: words.reason };
  const pace = input.pace ?? "normal";
  if (!EDIT_PACES.includes(pace)) {
    return { ok: false, reason: `Pick a pace: ${EDIT_PACES.join(", ")}.` };
  }
  const items: EditStyleItem[] = [EDIT_PARTS.cut(...PACE_CUTS[pace])];
  const choices = [
    captionParts(input.captions, captionStyles),
    motionParts(input),
    brollParts(input),
    gradeParts(input.grade),
    soundParts(input),
  ];
  for (const parts of choices) {
    if ("reason" in parts) return { ok: false, reason: parts.reason };
    items.push(...parts);
  }
  const filmed = said(input.filmed).slice(0, 30) || "Any";
  const shapes = [...new Set(input.shapes ?? [])].filter((shape) => EDIT_SHAPES.includes(shape));
  return {
    ok: true,
    draft: {
      kind: "edit_style",
      ...words,
      whenNotTo: said(input.whenNotTo).slice(0, 300),
      tags: tagsOf(filmed, input.tags),
      body: { items, filmed, shapes },
    },
  };
}

const PACE_WORDS: Record<EditPace, string> = {
  gentle: "gentle cuts",
  normal: "normal cuts",
  tight: "tight cuts",
  tightest: "the tightest cuts",
};

/**
 * An edit style copied from a video Copy Its Look studied: its pace from how long its
 * shots last, its grade and captions from the look, and its graphics, B-Roll and sound
 * from how the model saw it play. `captionStyle` is the name its captions were saved
 * under, with the look. The model looked once, when the video was studied; this is plain
 * rules.
 */
export function editStyleFromLook(
  proposal: Pick<LookProposal, "frame" | "captions" | "shotSeconds" | "plays">,
  {
    name,
    sourceName,
    captionStyle,
  }: { name: string; sourceName: string; captionStyle: string | null },
): EditStyleDraft {
  const plays = proposal.plays;
  const pace = paceFromShots(proposal.shotSeconds);
  const graphics =
    !plays || plays.graphics === "none"
      ? "none"
      : (plays.graphicsStyle ?? (plays.graphics === "many" ? "bold-hook" : "clean-talking-head"));
  const broll = plays?.broll === "lots" ? "medium" : plays?.broll === "some" ? "light" : "none";
  const sounds = plays?.sounds === "heavy" ? "heavy" : plays?.sounds === "light" ? "light" : "off";
  const captions = proposal.captions && captionStyle ? captionStyle : NO_CAPTIONS;

  const words = [
    PACE_WORDS[pace],
    captions === NO_CAPTIONS ? "no captions" : `${captionStyle} captions`,
    graphics === "none"
      ? "no motion graphics"
      : `${getPreset(graphics)?.name ?? graphics} graphics${plays?.graphics === "many" ? " on most lines" : ""}`,
    ...(broll === "none" ? [] : [`${broll === "medium" ? "lots of" : "some"} B-Roll`]),
    ...(plays?.music ? ["a music bed"] : []),
  ];
  const summary = `Copied from ${sourceName}: ${words.join(", ")}.`;
  return {
    name,
    summary: summary.length > 300 ? `${summary.slice(0, 297)}...` : summary,
    whenToUse: `Videos you want edited like ${sourceName}.`.slice(0, 300),
    filmed: "Any",
    tags: ["copied"],
    pace,
    captions,
    graphics,
    behind: plays?.behind === true,
    punchIns: plays?.punchIns === true,
    broll,
    ...(plays?.brollLook === "window" ? { brollLook: "window" as const } : {}),
    grade: {
      brightness: proposal.frame.brightness,
      contrast: proposal.frame.contrast,
      saturation: proposal.frame.saturation,
      warmth: proposal.frame.warmth,
    },
    sounds,
    music: plays?.music === true,
  };
}
