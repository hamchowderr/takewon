/**
 * # Edit styles
 *
 * An edit style is one pick that sets how a video is edited from start to finish: how hard
 * the pauses are cut, the captions, the motion graphics, the B-Roll, the colour, the sound
 * effects and the music. The styles themselves live in the Style Library (packages/
 * style-library, kind "edit_style"); this file is what a run does with one.
 *
 * An Edit In A Style step sits before the editing steps. It does no work of its own: when
 * a run starts, the style it names is read into an `EditStyleRecipe`, scaled by the
 * strength picked (Light, Normal or Strong), and laid onto the steps after it. A step's own
 * setting always wins; the style fills only what the step leaves to it, and the team's
 * settings fill whatever the style says nothing about. A part the style leaves out (no
 * B-Roll, no captions) turns the steps for it off, so the run hands the video on untouched
 * there. Brand values (logo, colours, fonts, music) never come from a style: the brand kit
 * fills them when each step runs, so one style suits every client.
 *
 * Everything here is plain rules. The only AI a style can use is the Plan Motion Graphics
 * step, and only when its graphics part asks for a plan.
 */
import { COLOUR_GRADE_STEP } from "@takewon/step-catalog";

import { BROLL_DEFAULTS, BROLL_OFTEN, type BrollOften, type BrollSettings } from "./broll";
import { CAPTION_STEPS } from "./captions";
import { CLEANUP_DEFAULTS } from "./cleanup";
import type { AutomationEdge, AutomationNode } from "./graph";
import { STYLE_BUSY } from "./motion-steps";
import { STYLE_SOUNDS } from "./motion-steps";
import { TEAM_STYLE } from "./motion-steps";
import { getPreset } from "./motion-presets";
import type { SoundLevel } from "./motion-pieces";
import { SOUND_LEVELS } from "./motion-pieces";
import type { MotionBusy } from "./motion-pieces";
import { MOTION_BUSY } from "./motion-pieces";

/** The node kind of the Edit In A Style step. */
export const EDIT_STYLE_KIND = "edit-style";

/** The catalog steps a style can switch off or fill, beside the dashboard's own steps. */
export const GRADE_STEP = COLOUR_GRADE_STEP;
export const MUSIC_STEP = "recipe-background-music";
export const LOUDNESS_STEP = "recipe-loudness";

export const EDIT_STRENGTHS = ["light", "normal", "strong"] as const;
export type EditStrength = (typeof EDIT_STRENGTHS)[number];
export const STRENGTH_LABELS: Record<EditStrength, string> = {
  light: "Light",
  normal: "Normal",
  strong: "Strong",
};
export const STRENGTH_WORDS: Record<EditStrength, string> = {
  light: "Gentler cuts, fewer graphics and cutaways, quieter sounds.",
  normal: "The style as it is made.",
  strong: "Tighter cuts, more graphics and cutaways, louder sounds.",
};

/** A grade as four numbers, in the ranges Match A Saved Look takes. */
export interface Grade {
  /** -0.3 to 0.3. */
  brightness: number;
  /** 0.6 to 1.6. */
  contrast: number;
  /** 0 to 2. */
  saturation: number;
  /** -1 (cool) to 1 (warm). */
  warmth: number;
}

export const NEUTRAL_GRADE: Grade = { brightness: 0, contrast: 1, saturation: 1, warmth: 0 };

/**
 * What a style says about each part of the edit, with every reference already looked up.
 * `null` means the style leaves that part out.
 */
export interface EditStyleRecipe {
  cut: { cutPausesOver: number; leavePause: number; retakes: boolean } | null;
  /** A caption style name: one of the built-in ones or the team's own. */
  captions: { style: string } | null;
  graphics: {
    /** A motion preset id (motion.ts MOTION_PRESETS). */
    preset: string;
    /** Have the AI plan which pieces go where, instead of plain rules. */
    plan: boolean;
    behind: boolean;
    outline: boolean;
    punchIns: boolean;
  } | null;
  broll: Pick<BrollSettings, "often" | "seconds" | "look"> | null;
  grade: Grade | null;
  /** Sound effects under the graphics. */
  sounds: SoundLevel;
  /** The brand's music under the voice, dipping while someone talks. */
  music: boolean;
  /** Bring the sound to the loudness platforms expect. */
  loudness: boolean;
}

const clamp = (value: number, low: number, high: number) =>
  Math.round(Math.min(high, Math.max(low, value)) * 100) / 100;

const shift = <T extends string>(list: readonly T[], value: T, by: number): T =>
  list[Math.min(list.length - 1, Math.max(0, list.indexOf(value) + by))]!;

/** The recipe made gentler (Light) or harder (Strong). Normal is the style as made. */
export function withStrength(recipe: EditStyleRecipe, strength: EditStrength): EditStyleRecipe {
  if (strength === "normal") return recipe;
  const by = strength === "light" ? -1 : 1;
  const cutBy = strength === "light" ? 1.5 : 0.7;
  return {
    ...recipe,
    cut: recipe.cut && {
      ...recipe.cut,
      cutPausesOver: clamp(recipe.cut.cutPausesOver * cutBy, 0.3, 5),
      leavePause: clamp(recipe.cut.leavePause * cutBy, 0, 1),
    },
    broll: recipe.broll && { ...recipe.broll, often: shift(BROLL_OFTEN, recipe.broll.often, by) },
    sounds: shift(SOUND_LEVELS, recipe.sounds, by),
  };
}

/** How busy the graphics are at a strength, from the preset's own level. */
export function busyAt(preset: string, strength: EditStrength): MotionBusy {
  const own = getPreset(preset)?.style.busy ?? "medium";
  if (strength === "normal") return own;
  return shift(MOTION_BUSY, own, strength === "light" ? -1 : 1);
}

const unset = (value: unknown) => value === undefined || value === null || value === "";

/** The steps a step leads to, however far, following every connection. */
export function stepsAfter(id: string, edges: AutomationEdge[]): Set<string> {
  const after = new Set<string>();
  const queue = [id];
  while (queue.length) {
    const at = queue.shift()!;
    for (const edge of edges) {
      if (edge.source === at && !after.has(edge.target)) {
        after.add(edge.target);
        queue.push(edge.target);
      }
    }
  }
  return after;
}

/** What a run needs to know beside the style to lay it on. */
export interface EditStyleContext {
  /** Whether the brand kit has music; without it the music step is turned off. */
  hasMusic: boolean;
}

/** What laying a style on one step works with. */
interface Laying {
  recipe: EditStyleRecipe;
  strength: EditStrength;
  context: EditStyleContext;
  input: Record<string, unknown>;
  /** Sets a setting left empty or at one of its defaults; one changed by hand wins. */
  fill: (key: string, value: unknown, ...defaults: unknown[]) => void;
}

/** Lays the style on a step's settings; false when the style leaves the step out (off). */
type Styler = (laying: Laying) => boolean;

/** The Edit In A Style parts of a plain "step" node, by its step id. */
const STEP_STYLERS: Record<string, Styler> = {
  ...Object.fromEntries(
    CAPTION_STEPS.map((id): [string, Styler] => [
      id,
      ({ recipe, fill }) => {
        if (!recipe.captions) return false;
        fill("caption_style", recipe.captions.style);
        return true;
      },
    ]),
  ),
  [GRADE_STEP]: ({ recipe, fill }) => {
    if (!recipe.grade) return false;
    for (const [key, value] of Object.entries(recipe.grade)) {
      fill(key, value, NEUTRAL_GRADE[key as keyof Grade]);
    }
    return true;
  },
  [MUSIC_STEP]: ({ recipe, input, context }) =>
    recipe.music && !(unset(input.music_url) && !context.hasMusic),
  [LOUDNESS_STEP]: ({ recipe }) => recipe.loudness,
};

/** How the style lays on each kind of step. */
const KIND_STYLERS: Record<string, (laying: Laying, node: AutomationNode) => boolean> = {
  cleanup: ({ recipe, fill }) => {
    if (!recipe.cut) return false;
    fill("cutPausesOver", recipe.cut.cutPausesOver, CLEANUP_DEFAULTS.cutPausesOver);
    fill("leavePause", recipe.cut.leavePause, CLEANUP_DEFAULTS.leavePause);
    fill("retakes", recipe.cut.retakes, CLEANUP_DEFAULTS.retakes);
    return true;
  },
  "broll-plan": ({ recipe }) => Boolean(recipe.broll),
  broll: ({ recipe, fill }) => {
    if (!recipe.broll) return false;
    fill("often", recipe.broll.often, BROLL_DEFAULTS.often);
    fill("seconds", recipe.broll.seconds, BROLL_DEFAULTS.seconds);
    fill("look", recipe.broll.look, BROLL_DEFAULTS.look);
    return true;
  },
  "motion-plan": ({ recipe }) => Boolean(recipe.graphics?.plan),
  motion: ({ recipe, strength, fill }) => {
    if (!recipe.graphics) return false;
    fill("style", recipe.graphics.preset, TEAM_STYLE);
    fill("behind", recipe.graphics.behind, false);
    fill("outline", recipe.graphics.outline, false);
    fill("punchIns", recipe.graphics.punchIns, false);
    fill("busy", busyAt(recipe.graphics.preset, strength), STYLE_BUSY);
    fill("sounds", recipe.sounds, STYLE_SOUNDS);
    return true;
  },
  "sound-effects": ({ recipe, fill }) => {
    if (recipe.sounds === "off") return false;
    fill("level", recipe.sounds, TEAM_STYLE);
    return true;
  },
  step: (laying, node) => {
    const styler = Object.hasOwn(STEP_STYLERS, node.stepId ?? "")
      ? STEP_STYLERS[node.stepId!]
      : undefined;
    return styler ? styler(laying) : true;
  },
};

/** One step with the style laid on, or the step as it was when the style says nothing. */
function styledNode(
  node: AutomationNode,
  recipe: EditStyleRecipe,
  strength: EditStrength,
  context: EditStyleContext,
): AutomationNode {
  const styler = Object.hasOwn(KIND_STYLERS, node.kind) ? KIND_STYLERS[node.kind] : undefined;
  if (node.off || !styler) return node;
  const input = { ...node.input };
  const fill = (key: string, value: unknown, ...defaults: unknown[]) => {
    const now = input[key];
    if (unset(now) || defaults.includes(now)) input[key] = value;
  };
  const kept = styler({ recipe, strength, context, input, fill }, node);
  return kept ? { ...node, input } : { ...node, off: true };
}

/**
 * The run's steps with each Edit In A Style step's style laid onto the steps after it.
 * `recipes` holds the recipe for each Edit In A Style step by its id; a step with none (its
 * style could not be found) changes nothing.
 */
export function applyEditStyles(
  nodes: AutomationNode[],
  edges: AutomationEdge[],
  recipes: Record<string, { recipe: EditStyleRecipe; strength: EditStrength }>,
  context: EditStyleContext,
): AutomationNode[] {
  let result = nodes;
  for (const styleNode of nodes) {
    if (styleNode.kind !== EDIT_STYLE_KIND || styleNode.off) continue;
    const picked = recipes[styleNode.id];
    if (!picked) continue;
    const recipe = withStrength(picked.recipe, picked.strength);
    const after = stepsAfter(styleNode.id, edges);
    result = result.map((node) =>
      after.has(node.id) ? styledNode(node, recipe, picked.strength, context) : node,
    );
  }
  return result;
}

/** The style and strength an Edit In A Style step names. */
export function editStyleSettings(input: Record<string, unknown>): {
  style: string;
  strength: EditStrength;
} {
  const style = typeof input.style === "string" ? input.style.trim() : "";
  const strength = EDIT_STRENGTHS.includes(input.strength as EditStrength)
    ? (input.strength as EditStrength)
    : "normal";
  return { style, strength };
}

/** A recipe from anything, every value kept in its range, for styles saved by people. */
export function tidyRecipe(value: unknown): EditStyleRecipe {
  const raw = (value ?? {}) as Record<string, unknown>;
  const object = (one: unknown) =>
    one && typeof one === "object" ? (one as Record<string, unknown>) : null;
  const number = (one: unknown, low: number, high: number, fallback: number) =>
    typeof one === "number" && Number.isFinite(one) ? clamp(one, low, high) : fallback;
  const cut = object(raw.cut);
  const captions = object(raw.captions);
  const graphics = object(raw.graphics);
  const broll = object(raw.broll);
  const grade = object(raw.grade);
  return {
    cut: cut && {
      cutPausesOver: number(cut.cutPausesOver, 0.3, 5, CLEANUP_DEFAULTS.cutPausesOver),
      leavePause: number(cut.leavePause, 0, 1, CLEANUP_DEFAULTS.leavePause),
      retakes: cut.retakes !== false,
    },
    captions:
      captions && typeof captions.style === "string"
        ? { style: captions.style.trim().slice(0, 60) }
        : null,
    graphics:
      graphics && getPreset(graphics.preset)
        ? {
            preset: graphics.preset as string,
            plan: graphics.plan === true,
            behind: graphics.behind === true,
            outline: graphics.outline === true,
            punchIns: graphics.punchIns === true,
          }
        : null,
    broll: broll && {
      often: BROLL_OFTEN.includes(broll.often as BrollOften)
        ? (broll.often as BrollOften)
        : BROLL_DEFAULTS.often,
      seconds: number(broll.seconds, 1.5, 8, BROLL_DEFAULTS.seconds),
      look: broll.look === "window" ? "window" : "full",
    },
    grade: grade && {
      brightness: number(grade.brightness, -0.3, 0.3, 0),
      contrast: number(grade.contrast, 0.6, 1.6, 1),
      saturation: number(grade.saturation, 0, 2, 1),
      warmth: number(grade.warmth, -1, 1, 0),
    },
    sounds: SOUND_LEVELS.includes(raw.sounds as SoundLevel) ? (raw.sounds as SoundLevel) : "off",
    music: raw.music === true,
    loudness: raw.loudness !== false,
  };
}

/** The recipe as a few plain lines, for the agent and the step's panel. */
export function recipeText(name: string, recipe: EditStyleRecipe, strength: EditStrength): string {
  const scaled = withStrength(recipe, strength);
  const lines = [`Edit style: ${name} (${STRENGTH_LABELS[strength]}).`];
  lines.push(
    scaled.cut
      ? `Cut: pauses over ${scaled.cut.cutPausesOver}s taken down to ${scaled.cut.leavePause}s${scaled.cut.retakes ? ", last take of each line kept" : ""}.`
      : "Cut: left as recorded.",
  );
  lines.push(
    scaled.captions
      ? `Captions: ${scaled.captions.style || "your team's style"}.`
      : "Captions: none.",
  );
  const preset = scaled.graphics ? getPreset(scaled.graphics.preset) : undefined;
  lines.push(
    scaled.graphics && preset
      ? `Graphics: ${preset.name}, ${busyAt(scaled.graphics.preset, strength)}${scaled.graphics.plan ? ", planned by AI" : ""}${scaled.graphics.behind ? ", words behind the speaker" : ""}${scaled.graphics.punchIns ? ", punch-ins" : ""}.`
      : "Graphics: none.",
  );
  lines.push(
    scaled.broll ? `B-Roll: ${scaled.broll.often}, ${scaled.broll.look}.` : "B-Roll: none.",
  );
  lines.push(scaled.grade ? "Colour: graded." : "Colour: left as filmed.");
  lines.push(
    `Sound: effects ${scaled.sounds}${scaled.music ? ", brand music under the voice" : ""}${scaled.loudness ? ", platform loudness" : ""}.`,
  );
  return lines.join("\n");
}
