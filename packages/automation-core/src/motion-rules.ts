/**
 * Motion graphics and sound effects placed by plain rules, from a video's words, its
 * chapters and the team's Motion settings, for when no AI plan is used.
 */
import type { Word } from "./moments";
import type { Chapter } from "./moments-chapters";
import {
  BUSY_GAP,
  type MotionPlan,
  type MotionSetup,
  type PlacedPiece,
  type PlacedSound,
} from "./motion";
import type { SoundLevel } from "./motion-pieces";
import { pieceInfo } from "./motion-pieces";
import type { MotionPieceType } from "./motion-pieces";

export interface RulesInput {
  words: Word[];
  duration: number;
  setup: MotionSetup;
  /** Chapters of this video, when a Chapters step ran before. */
  chapters?: Chapter[];
  /** A title for the opening card, such as the file's name. */
  title?: string;
  /** The team's logo link, for the logo piece. */
  logo?: string;
  /**
   * What a Plan Motion Graphics step placed between the opening and the ending. Given,
   * these take the place of the numbers found by rules.
   */
  beats?: PlacedPiece[];
}

const round2 = (value: number) => Math.round(value * 100) / 100;

const NUMBER_WORD = /^([$£€]?)(\d[\d,.]*)(%|k|m|bn|x)?$/i;
const UNITS = new Set([
  "percent",
  "per",
  "cent",
  "million",
  "billion",
  "thousand",
  "hundred",
  "times",
  "k",
]);
const STOP_WORDS = new Set([
  "and",
  "but",
  "so",
  "or",
  "because",
  "the",
  "a",
  "an",
  "to",
  "of",
  "that",
  "which",
  "is",
  "was",
  "it",
]);

const TRAILING_WORDS = new Set([
  "in",
  "on",
  "at",
  "for",
  "with",
  "by",
  "from",
  "this",
  "my",
  "our",
]);

const YEAR = /^(19|20)\d\d$/;

const bare = (text: string) => text.replace(/^[^\p{L}\p{N}$£€]+|[^\p{L}\p{N}%]+$/gu, "");
const unitAt = (words: Word[], at: number) => bare(words[at]?.text ?? "").toLowerCase();

/**
 * The units said after a number, joined on: "40 percent" -> "40%", "3 million" ->
 * "3 million". Says where the words after the units start.
 */
function withUnits(words: Word[], from: number, text: string) {
  let figure = text;
  let next = from;
  while (next < words.length && UNITS.has(unitAt(words, next))) {
    const unit = unitAt(words, next);
    if (unit === "percent") figure += "%";
    else if (unit !== "per" && unit !== "cent") figure += ` ${unit}`;
    if (unit === "per" && unitAt(words, next + 1) === "cent") {
      figure += "%";
      next++;
    }
    next++;
  }
  return { figure, next };
}

/** Up to four words after a number saying what it counts, without a trailing "in" or "for". */
function labelFrom(words: Word[], from: number): string[] {
  const label: string[] = [];
  for (let j = from; j < words.length && label.length < 4; j++) {
    const word = bare(words[j].text);
    if (!word || YEAR.test(word)) break;
    if (label.length > 0 && STOP_WORDS.has(word.toLowerCase())) break;
    label.push(word);
    if (/[.,!?;:]$/.test(words[j].text)) break;
  }
  while (label.length > 0 && TRAILING_WORDS.has(label[label.length - 1].toLowerCase())) {
    label.pop();
  }
  return label;
}

/** Numbers said in the transcript, each with a few words saying what it counts. */
export function spokenNumbers(words: Word[]): { at: number; figure: string; label: string }[] {
  const found: { at: number; figure: string; label: string }[] = [];
  for (let i = 0; i < words.length; i++) {
    const text = bare(words[i].text);
    const match = NUMBER_WORD.exec(text);
    if (!match) continue;
    const value = Number(match[2].replace(/,/g, ""));
    if (!Number.isFinite(value)) continue;
    const { figure, next } = withUnits(words, i + 1, text);
    const label = labelFrom(words, next);
    const plain = !match[1] && !match[3];
    // A lone small whole number is usually just counting ("2 things"); years read as years.
    const isYear = YEAR.test(text) && plain;
    const isSmall = value < 10 && plain && figure === text;
    if (isYear || isSmall || label.length === 0) continue;
    found.push({ at: words[i].start, figure: figure.trim(), label: label.join(" ").toLowerCase() });
  }
  return found;
}

/** Pieces placed so far, which keep two pieces from sharing a place at the same time. */
class Placing {
  readonly pieces: PlacedPiece[] = [];
  constructor(readonly duration: number) {}

  private free(start: number, length: number, type: MotionPieceType) {
    const place = pieceInfo(type).place;
    const end = start + length;
    if (start < 0 || end > this.duration) return false;
    return this.pieces.every(
      (other) =>
        pieceInfo(other.type).place !== place ||
        end <= other.start ||
        start >= other.start + other.duration,
    );
  }

  add(piece: PlacedPiece) {
    if (!this.free(piece.start, piece.duration, piece.type)) return false;
    this.pieces.push({ ...piece, start: round2(piece.start), duration: round2(piece.duration) });
    return true;
  }

  length(type: MotionPieceType) {
    return Math.min(pieceInfo(type).seconds, this.duration);
  }

  endLength(type: MotionPieceType) {
    return Math.min(pieceInfo(type).seconds, Math.max(0, this.duration - 0.3));
  }
}

function placeOpening(placing: Placing, input: RulesInput, on: Set<MotionPieceType>) {
  const { style } = input.setup;
  const { duration } = placing;
  const title = input.title?.trim();
  if (style.opening === "title" && title && on.has("title") && duration >= 4) {
    placing.add({ type: "title", start: 0.2, duration: placing.length("title"), title });
  } else if (style.opening === "logo" && input.logo && duration >= 3) {
    // A sting opens the video on the logo alone, so it starts at once and stays short.
    const sting = style.designs?.logo === "sting";
    placing.add({
      type: "logo",
      start: sting ? 0 : 0.2,
      duration: sting ? Math.min(2.2, duration) : placing.length("logo"),
      image: input.logo,
    });
  }
}

/** The speaker's name, a moment after they first talk. */
function placeName(placing: Placing, { words, setup }: RulesInput) {
  if (!setup.hostName || words.length === 0) return;
  const at = Math.max(words[0].start + 0.5, 0.5);
  for (const start of [at, at + 3, at + 6]) {
    const placed = placing.add({
      type: "lower_third",
      start,
      duration: placing.length("lower_third"),
      title: setup.hostName,
      subtitle: setup.hostRole || undefined,
    });
    if (placed) return;
  }
}

/** A card at each chapter after the first, or a transition when cards are off. */
function placeChapters(placing: Placing, chapters: Chapter[], on: Set<MotionPieceType>) {
  for (const chapter of chapters.slice(1)) {
    if (on.has("chapter")) {
      placing.add({
        type: "chapter",
        start: chapter.start,
        duration: placing.length("chapter"),
        title: chapter.title,
      });
    } else if (on.has("transition")) {
      placing.add({
        type: "transition",
        start: Math.max(0, chapter.start - 0.35),
        duration: placing.length("transition"),
      });
    }
  }
}

/** Numbers that are said, the style's gap apart. */
function placeNumbers(placing: Placing, words: Word[], gap: number) {
  let last = -Infinity;
  for (const number of spokenNumbers(words)) {
    if (number.at - last < gap) continue;
    const placed = placing.add({
      type: "stat",
      start: number.at,
      duration: placing.length("stat"),
      title: number.figure,
      subtitle: number.label,
    });
    if (placed) last = number.at;
  }
}

function placeEnding(placing: Placing, input: RulesInput, on: Set<MotionPieceType>) {
  const { setup } = input;
  const { duration } = placing;
  const ending = setup.style.ending;
  if (ending === "follow" && on.has("follow") && setup.handle && duration >= 8) {
    const seconds = placing.endLength("follow");
    placing.add({
      type: "follow",
      start: duration - seconds - 0.3,
      duration: seconds,
      title: setup.handle,
      subtitle: setup.callToAction || undefined,
    });
  } else if (ending === "logo" && input.logo && duration >= 5) {
    const seconds = placing.endLength("logo");
    placing.add({
      type: "logo",
      start: duration - seconds - 0.3,
      duration: seconds,
      image: input.logo,
    });
  }
}

/**
 * Places pieces on one video by plain rules, from its words, its chapters and the team's
 * Motion settings. Two pieces never share a place on screen at the same time, and pieces
 * of one kind keep the style's gap between them.
 */
export function planMotionByRules(input: RulesInput): MotionPlan {
  const { style } = input.setup;
  const on = new Set(style.pieces);
  const placing = new Placing(input.duration);
  placeOpening(placing, input, on);
  if (on.has("lower_third")) placeName(placing, input);
  placeChapters(placing, input.chapters ?? [], on);
  // What the AI plan placed, when there is one.
  for (const beat of input.beats ?? []) {
    if (on.has(beat.type)) placing.add(beat);
  }
  if (on.has("stat") && !input.beats) placeNumbers(placing, input.words, BUSY_GAP[style.busy]);
  placeEnding(placing, input, on);
  const pieces = [...placing.pieces].sort((a, b) => a.start - b.start);
  return { pieces, sounds: [] };
}

export interface SoundRulesInput {
  words: Word[];
  duration: number;
  level: Exclude<SoundLevel, "off">;
  chapters?: Chapter[];
}

/**
 * Sound effects on a video with no motion graphics, by plain rules: a hit as it opens, a
 * whoosh at each chapter, a pop on numbers that are said (heavy: every one, light: a few)
 * and a ding as it ends.
 */
export function planSoundsByRules(input: SoundRulesInput): PlacedSound[] {
  const { words, duration, level } = input;
  const sounds: PlacedSound[] = [];
  if (duration <= 0) return sounds;
  if (words.length > 0) sounds.push({ sound: "impact", at: Math.max(0, words[0].start - 0.05) });
  for (const chapter of (input.chapters ?? []).slice(1)) {
    sounds.push({ sound: "whoosh", at: Math.max(0, chapter.start - 0.3) });
  }
  const gap = level === "heavy" ? 1.5 : 10;
  let last = -Infinity;
  for (const number of spokenNumbers(words)) {
    if (number.at - last < gap) continue;
    sounds.push({ sound: "pop", at: number.at });
    last = number.at;
  }
  if (duration > 6) sounds.push({ sound: "ding", at: Math.max(0, duration - 1.2) });
  return sounds
    .filter((one) => one.at < duration)
    .sort((a, b) => a.at - b.at)
    .map((one) => ({ ...one, at: round2(one.at) }));
}
