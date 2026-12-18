import { type Word, findQuote, quoteKeys } from "./moments";
import {
  BUSY_GAP,
  MAX_MOTION_NOTES,
  type MotionPlan,
  type MotionSetup,
  OUTLINE_STYLES,
  type OutlineStyle,
  type PlacedOutline,
  type PlacedPiece,
  type PlacedSpeakerEffect,
  type PlacedZoom,
  PUNCH_STYLES,
  type PunchStyle,
  SPEAKER_EFFECT_STYLES,
  speakerEffectInfo,
  type SpeakerEffectStyle,
} from "./motion";
import {
  type SoundLevel,
  type MotionBusy,
  MOTION_BUSY,
  SOUND_LEVELS,
  type MotionLook,
  MOTION_SOUNDS,
  type MotionSound,
  pieceInfo,
} from "./motion-pieces";
import { getPreset } from "./motion-presets";

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
  list.includes(value as T) ? (value as T) : fallback;

const round2 = (value: number) => Math.round(value * 100) / 100;

// ---------------------------------------------------------------------------------------
// The Add Motion Graphics and Add Sound Effects steps

/** "team" keeps the team's style from Settings > Motion; a preset id uses that one. */
export const TEAM_STYLE = "team";
/** "style" plays the sounds the style has; the others set the level for this step. */
export const STYLE_SOUNDS = "style";
/** "style" keeps how busy the style is; light, medium or busy set it for this step. */
export const STYLE_BUSY = "style";

export interface MotionStepSettings {
  style: string;
  /** The opening title. Empty uses the name of the file that started the run. */
  title: string;
  sounds: typeof STYLE_SOUNDS | SoundLevel;
  /** How busy the graphics are; "style" keeps the style's own. An edit style sets this. */
  busy: typeof STYLE_BUSY | MotionBusy;
  /** The opening title as big words behind the speaker's head, and keywords behind them too. */
  behind: boolean;
  /** An outline around the speaker while pieces sit behind them, or as it opens. */
  outline: boolean;
  outlineStyle: OutlineStyle;
  /** A camera move as each keyword or number lands. */
  punchIns: boolean;
  punchStyle: PunchStyle;
  /** Speaker effects on the bigger moments (numbers and quotes, else keywords). */
  speakerEffects: boolean;
  /** Which speaker effects it takes turns with. */
  speakerStyles: SpeakerEffectStyle[];
}

export function motionStepSettings(input: Record<string, unknown>): MotionStepSettings {
  const style = getPreset(input.style) ? (input.style as string) : TEAM_STYLE;
  const title = typeof input.title === "string" ? input.title.trim().slice(0, 120) : "";
  const sounds = oneOf([STYLE_SOUNDS, ...SOUND_LEVELS] as const, input.sounds, STYLE_SOUNDS);
  return {
    style,
    title,
    sounds,
    busy: oneOf([STYLE_BUSY, ...MOTION_BUSY] as const, input.busy, STYLE_BUSY),
    behind: input.behind === true,
    outline: input.outline === true,
    outlineStyle: oneOf(OUTLINE_STYLES, input.outlineStyle, "sketch"),
    punchIns: input.punchIns === true,
    punchStyle: oneOf(PUNCH_STYLES, input.punchStyle, "punch"),
    speakerEffects: input.speakerEffects === true,
    speakerStyles: speakerStylesOf(input.speakerStyles),
  };
}

/** The setup with the step's own busy level, when it sets one. */
export function withStepBusy(
  setup: MotionSetup,
  settings: Pick<MotionStepSettings, "busy">,
): MotionSetup {
  if (settings.busy === STYLE_BUSY || settings.busy === setup.style.busy) return setup;
  return { ...setup, style: { ...setup.style, busy: settings.busy } };
}

/** The speaker effects a step picked, in the toolkit's order; none picked means all of them. */
export function speakerStylesOf(value: unknown): SpeakerEffectStyle[] {
  const picked = Array.isArray(value)
    ? SPEAKER_EFFECT_STYLES.filter((style) => value.includes(style))
    : [];
  return picked.length ? picked : [...SPEAKER_EFFECT_STYLES];
}

/** Seconds kept between two speaker effects, so they stay special. */
export const SPEAKER_EFFECT_GAP = 8;

/** How long a punch-in holds, and how far in it goes. */
export const PUNCH_IN = { seconds: 1.2, scale: 1.2 };
/** How far each step move goes in: a push-through goes into the face, the room pushes in a little. */
const PUNCH_SCALE: Record<PunchStyle, number> = { punch: PUNCH_IN.scale, through: 2.4, dolly: 1.3 };
/** How long the outline shows as the video opens when nothing sits behind the speaker. */
const OUTLINE_OPENING = 3;

/**
 * The Add Motion Graphics step's own switches laid onto a plan: the opening title becomes big
 * words behind the speaker and keywords move behind them, a sticker outline rings the speaker
 * while anything sits behind them, and the picture punches in on keywords and numbers.
 */
export function withStepEffects(
  plan: MotionPlan,
  settings: Pick<MotionStepSettings, "behind" | "outline" | "punchIns"> &
    Partial<
      Pick<MotionStepSettings, "outlineStyle" | "punchStyle" | "speakerEffects" | "speakerStyles">
    >,
  duration: number,
): MotionPlan {
  const pieces = plan.pieces.map((piece): PlacedPiece => {
    if (!settings.behind) return piece;
    if (piece.type === "title") return { ...piece, type: "big_text", layer: "behind" };
    if (piece.type === "keyword") return { ...piece, layer: "behind" };
    return piece;
  });
  const outlines: PlacedOutline[] = [];
  if (settings.outline) {
    const style = settings.outlineStyle ?? "sketch";
    const behind = pieces.filter((piece) => piece.layer === "behind");
    if (behind.length > 0) {
      for (const piece of behind) {
        outlines.push({ start: piece.start, duration: piece.duration, style });
      }
    } else if (duration > 1) {
      outlines.push({ start: 0, duration: round2(Math.min(OUTLINE_OPENING, duration)), style });
    }
  }
  const move = settings.punchStyle ?? "punch";
  const zooms: PlacedZoom[] = [];
  if (settings.punchIns) {
    let free = 0;
    for (const piece of pieces) {
      if (piece.type !== "keyword" && piece.type !== "stat") continue;
      if (piece.start < free) continue;
      const length = Math.min(PUNCH_IN.seconds, duration - piece.start);
      if (length < 0.3) continue;
      zooms.push({
        start: piece.start,
        duration: round2(length),
        scale: PUNCH_SCALE[move],
        ...(move === "punch" ? {} : { style: move }),
      });
      free = piece.start + length + 0.3;
    }
  }
  const speaker = settings.speakerEffects
    ? placeSpeakerEffects(pieces, settings.speakerStyles ?? [...SPEAKER_EFFECT_STYLES], duration)
    : [];
  return {
    ...plan,
    pieces,
    ...(outlines.length ? { outlines } : {}),
    ...(zooms.length ? { zooms } : {}),
    ...(speaker.length ? { speaker } : {}),
  };
}

/**
 * Speaker effects on the bigger moments, by plain rules: numbers and quotes first, keywords
 * when there are none, at least SPEAKER_EFFECT_GAP seconds apart, taking turns through the
 * picked effects so the same one never shows twice in a row.
 */
export function placeSpeakerEffects(
  pieces: PlacedPiece[],
  styles: SpeakerEffectStyle[],
  duration: number,
): PlacedSpeakerEffect[] {
  if (styles.length === 0) return [];
  const big = pieces.filter((piece) => piece.type === "stat" || piece.type === "quote");
  const moments = [...(big.length ? big : pieces.filter((piece) => piece.type === "keyword"))].sort(
    (a, b) => a.start - b.start,
  );
  const placed: PlacedSpeakerEffect[] = [];
  let free = 0;
  for (const piece of moments) {
    if (piece.start < free) continue;
    const style = styles[placed.length % styles.length];
    const length = Math.min(speakerEffectInfo(style).seconds, duration - piece.start);
    if (length < 0.8) continue;
    placed.push({ style, start: round2(piece.start), duration: round2(length) });
    free = piece.start + Math.max(length, SPEAKER_EFFECT_GAP);
  }
  return placed;
}

export interface SoundStepSettings {
  /** "team" uses the level in Settings > Motion; a team with sounds off gets light. */
  level: typeof TEAM_STYLE | Exclude<SoundLevel, "off">;
}

export function soundStepSettings(input: Record<string, unknown>): SoundStepSettings {
  return { level: oneOf([TEAM_STYLE, "light", "heavy"] as const, input.level, TEAM_STYLE) };
}

/** The level an Add Sound Effects step plays at. */
export function soundStepLevel(
  team: MotionSetup,
  settings: SoundStepSettings,
): Exclude<SoundLevel, "off"> {
  if (settings.level !== TEAM_STYLE) return settings.level;
  return team.style.sound === "heavy" ? "heavy" : "light";
}

/** The level an Add Motion Graphics step's piece sounds play at. */
export function motionStepLevel(setup: MotionSetup, settings: MotionStepSettings): SoundLevel {
  return settings.sounds === STYLE_SOUNDS ? setup.style.sound : settings.sounds;
}

// ---------------------------------------------------------------------------------------
// The Plan Motion Graphics step (AI)

/** The pieces the AI places between the opening and the ending. */
export const PLANNED_PIECES = ["keyword", "stat", "quote", "chapter", "transition"] as const;
export type PlannedPiece = (typeof PLANNED_PIECES)[number];

/** Most beats the AI is asked for on one video. */
export const MAX_BEATS = 40;

/** What Plan Motion Graphics asks the model for, from the style the motion step uses. */
export interface MotionPlanSettings {
  /** At most this many beats. */
  count: number;
  /** Seconds kept between two beats. */
  gap: number;
  pieces: PlannedPiece[];
  /** Whether a keyword may say what is not said word for word. */
  showsUnsaid: boolean;
  /** Whether each beat should pick its sound. */
  sounds: boolean;
  look: MotionLook;
  /** The team's style notes from Settings > Motion. */
  notes: string;
  /** What the step's own setting asks the beats to favour. */
  lookFor: string;
}

export function motionPlanSettings(
  setup: MotionSetup,
  duration: number,
  input: Record<string, unknown>,
  level: SoundLevel = setup.style.sound,
): MotionPlanSettings {
  const gap = BUSY_GAP[setup.style.busy];
  return {
    count: Math.max(1, Math.min(MAX_BEATS, Math.ceil(duration / gap))),
    gap,
    pieces: PLANNED_PIECES.filter((type) => setup.style.pieces.includes(type)),
    showsUnsaid: setup.style.showsUnsaid,
    sounds: level !== "off",
    look: setup.style.look,
    notes: setup.notes.slice(0, MAX_MOTION_NOTES),
    lookFor: typeof input.lookFor === "string" ? input.lookFor.trim().slice(0, 1000) : "",
  };
}

/** What the model hands back for one beat. */
export interface MotionPick {
  /** The words said as the piece comes in, quoted from the transcript. */
  quote: string;
  piece: string;
  /** What the piece shows: the word, the figure, or the chapter's name. */
  text: string;
  /** The small line under it: what a figure counts. */
  subtitle: string;
  /** A sound from the list, "none", or empty for the piece's own. */
  sound: string;
}

const str = (value: unknown, max: number) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

/** The beats in a model answer, keeping only well-formed ones. */
export function motionPicksFrom(answer: unknown): MotionPick[] {
  const list = (answer as { beats?: unknown } | null)?.beats;
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      const one = (item ?? {}) as Record<string, unknown>;
      return {
        quote: str(one.quote, 2000),
        piece: str(one.piece, 30),
        text: str(one.text, 120),
        subtitle: str(one.subtitle, 120),
        sound: str(one.sound, 20),
      };
    })
    .filter((pick) => pick.quote !== "")
    .slice(0, MAX_BEATS * 2);
}

/**
 * The plan's beats placed on the words: each quote found word for word (a beat whose
 * quote is not there is dropped and counted), with the pieces the style does not use, and
 * keywords that say what was not said when the style keeps to what is said, left out.
 */
export function motionBeatsFromPicks(
  words: Word[],
  picks: MotionPick[],
  settings: Pick<MotionPlanSettings, "pieces" | "showsUnsaid">,
): { beats: PlacedPiece[]; dropped: number } {
  const beats: PlacedPiece[] = [];
  let dropped = 0;
  for (const pick of picks) {
    const type = pick.piece as PlannedPiece;
    if (!settings.pieces.includes(type)) continue;
    const found = findQuote(words, pick.quote);
    if (!found) {
      dropped++;
      continue;
    }
    const said = words
      .slice(found.first, found.last + 1)
      .map((word) => word.text)
      .join(" ")
      .trim();
    const start = words[found.first].start;
    const info = pieceInfo(type);
    let duration = info.seconds;
    let title = pick.text;
    let subtitle: string | undefined = pick.subtitle || undefined;
    if (type === "quote") {
      // The quote card shows what was said, for as long as it is said.
      title = said.slice(0, 160);
      subtitle = undefined;
      duration = Math.min(8, Math.max(info.seconds, words[found.last].end - start + 1));
    } else if (type === "keyword") {
      if (!title) continue;
      if (!settings.showsUnsaid) {
        const heard = new Set(quoteKeys(said));
        if (!quoteKeys(title).every((key) => heard.has(key))) continue;
      }
      subtitle = undefined;
    } else if (type === "transition") {
      title = "";
      subtitle = undefined;
    } else if (!title) {
      continue;
    }
    const sound =
      pick.sound === "none"
        ? null
        : MOTION_SOUNDS.includes(pick.sound as MotionSound)
          ? (pick.sound as MotionSound)
          : undefined;
    beats.push({
      type,
      start: round2(type === "transition" ? Math.max(0, start - 0.35) : start),
      duration: round2(duration),
      ...(title ? { title } : {}),
      ...(subtitle ? { subtitle } : {}),
      ...(sound !== undefined ? { sound } : {}),
    });
  }
  beats.sort((a, b) => a.start - b.start);
  return { beats, dropped };
}

/**
 * What an Add Motion Graphics or Add Sound Effects step says when it found nothing to put on
 * a video, so the video went on as it was. Names what is missing when the style's pieces
 * wait on a name or handle no one has set.
 */
export function nothingToDrawNote(
  kind: "motion" | "sound-effects",
  setup: MotionSetup,
  videos = 1,
): string {
  const which = videos === 1 ? "the video" : "the videos";
  if (kind === "sound-effects") {
    return `No sound effect fit ${which}, so ${videos === 1 ? "it" : "they"} went on unchanged.`;
  }
  const lead = `Nothing to draw on ${which}, so ${videos === 1 ? "it" : "they"} went on unchanged.`;
  const wanted = [
    setup.style.pieces.includes("lower_third") && !setup.hostName.trim() ? "a speaker name" : null,
    (setup.style.pieces.includes("follow") || setup.style.ending === "follow") &&
    !setup.handle.trim()
      ? "a handle"
      : null,
  ].filter((one): one is string => one !== null);
  if (wanted.length === 0) return lead;
  return `${lead} Add ${wanted.join(" and ")} in Settings, under Motion, for the name and follow cards to show.`;
}
