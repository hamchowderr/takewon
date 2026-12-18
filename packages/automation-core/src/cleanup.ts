/**
 * Clean Up Pauses And Retakes: the raw recording made ready to edit, by plain rules and
 * no AI. Long pauses are taken down to a short breath (where the toolkit's silence
 * detection heard them), a line said again is kept only as its last take, and when the
 * creator says "hook one", "hook two"… before each opening and "body" before the main
 * part, every hook take comes back as a file of its own.
 *
 * Everything here works on the transcript's words and their timings, and on the pauses
 * the toolkit heard. The cuts are whole video frames, and the sound is cut on the same
 * frames, so picture and voice stay together however many cuts there are. With J-cuts on,
 * each join's picture cuts a few frames after its sound, so the next line is heard just
 * before it is seen; everywhere else they are still on the very same frame.
 */
import { findMarkers, findRetakes } from "./cleanup-takes";
import type { Word } from "./moments";

/** A stretch of the recording, in seconds. */
export interface Range {
  start: number;
  end: number;
}

export const HOOK_MODES = ["said", "count", "none"] as const;
export type HookMode = (typeof HOOK_MODES)[number];
export const MAX_HOOKS = 9;

export interface CleanupSettings {
  /** Pauses longer than this, in seconds, are taken down. */
  cutPausesOver: number;
  /** How much of each long pause is left, in seconds, so speech still breathes. */
  leavePause: number;
  /** Keep only the last take of a line said more than once. */
  retakes: boolean;
  /**
   * How hook takes are found. "said": the creator says "hook one", "hook two"… and "body".
   * "count": the first `hookCount` takes of the recording are hooks. "none": one video.
   */
  hooks: HookMode;
  hookCount: number;
  /** Who filmed it; their files are kept in a folder of their own. */
  creator: string;
  /**
   * J-cuts: at every join the next line's sound starts this many frames before its
   * picture. 0 cuts both on the same frame.
   */
  jcut: number;
}

/** The most frames a J-cut may lead by. Past ten it stops smoothing a cut and becomes a style. */
export const MAX_JCUT = 10;
/** The lead suggested when J-cuts are first switched on. */
export const JCUT_SUGGESTED = 4;

export const CLEANUP_DEFAULTS: CleanupSettings = {
  cutPausesOver: 0.6,
  leavePause: 0.25,
  retakes: true,
  hooks: "said",
  hookCount: 3,
  creator: "",
  jcut: 0,
};

const clamp = (value: unknown, low: number, high: number, fallback: number) => {
  const number = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(high, Math.max(low, number));
};

/** The step's settings with every gap filled by its default. */
export function cleanupSettings(input: Record<string, unknown>): CleanupSettings {
  const hooks = HOOK_MODES.includes(input.hooks as HookMode)
    ? (input.hooks as HookMode)
    : CLEANUP_DEFAULTS.hooks;
  const cutPausesOver = clamp(input.cutPausesOver, 0.3, 5, CLEANUP_DEFAULTS.cutPausesOver);
  return {
    cutPausesOver,
    leavePause: clamp(input.leavePause, 0, Math.min(1, cutPausesOver), CLEANUP_DEFAULTS.leavePause),
    retakes: input.retakes !== false,
    hooks,
    hookCount: Math.round(clamp(input.hookCount, 1, MAX_HOOKS, CLEANUP_DEFAULTS.hookCount)),
    creator: typeof input.creator === "string" ? input.creator.trim().slice(0, 80) : "",
    jcut: Math.round(clamp(input.jcut, 0, MAX_JCUT, CLEANUP_DEFAULTS.jcut)),
  };
}

// The plan -----------------------------------------------------------------------------

// Speech is kept from just before its first word to just after its last.
const LEAD = 0.08;
const TAIL = 0.15;
// A gap this long between words counts as a pause even where the silence check heard
// noise (a busy room), so it is taken down too.
const WORD_GAP_PAUSE = 1.5;
// "count" mode: a take ends at a pause at least this long.
const TAKE_GAP = 1;

export interface CleanupPart {
  /** "hook01".."hook09", "body", or null for the one cleaned video. */
  label: string | null;
  /** The stretches kept, in order, in the recording's own time. */
  keep: Range[];
}

export interface CleanupPlan {
  parts: CleanupPart[];
  /** How long the recording was, and how long what is kept runs. */
  before: number;
  after: number;
  /** Long pauses taken down, and the seconds that saved. */
  pauses: number;
  pauseSeconds: number;
  /** Takes dropped, and their seconds. */
  retakes: number;
  retakeSeconds: number;
  /** Hook takes split out. */
  hooks: number;
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const total = (ranges: Range[]) => ranges.reduce((sum, range) => sum + range.end - range.start, 0);

/** One section of the recording: its kept words, as runs of word indexes. */
function runsOf(kept: boolean[], first: number, last: number): [number, number][] {
  const runs: [number, number][] = [];
  let start = -1;
  for (let index = first; index <= last + 1; index++) {
    const on = index <= last && kept[index];
    if (on && start < 0) start = index;
    if (!on && start >= 0) {
      runs.push([start, index - 1]);
      start = -1;
    }
  }
  return runs;
}

/**
 * The stretches to keep of one section: each run of kept words, from just before its
 * first word to just after its last, with every long pause inside taken down to
 * `leavePause`. Counts what the pauses saved into `counted`.
 */
function keepOf(
  words: Word[],
  runs: [number, number][],
  pauses: Range[],
  settings: CleanupSettings,
  bounds: Range,
  counted: { pauses: number; seconds: number },
): Range[] {
  const keep: Range[] = [];
  for (const [first, last] of runs) {
    const before = words[first - 1];
    const after = words[last + 1];
    const start = Math.max(bounds.start, before ? before.end : 0, words[first].start - LEAD);
    const end = Math.min(bounds.end, after ? after.start : bounds.end, words[last].end + TAIL);
    if (end - start < 0.05) continue;
    // The long pauses inside this stretch: heard ones, and long gaps between its words.
    const gaps: Range[] = pauses.filter((pause) => pause.end > start && pause.start < end);
    for (let index = first; index < last; index++) {
      const gap = { start: words[index].end, end: words[index + 1].start };
      if (gap.end - gap.start < WORD_GAP_PAUSE) continue;
      if (!gaps.some((pause) => pause.start <= gap.start + 0.1 && pause.end >= gap.end - 0.1)) {
        gaps.push(gap);
      }
    }
    gaps.sort((a, b) => a.start - b.start);
    let from = start;
    for (const gap of gaps) {
      // Never into a word: the cut stays between the words on either side of the pause.
      const wordBefore = [...words.slice(first, last + 1)]
        .reverse()
        .find((word) => word.start < gap.start + 0.05);
      const wordAfter = words.slice(first, last + 1).find((word) => word.end > gap.end - 0.05);
      const low = Math.max(gap.start, wordBefore ? wordBefore.end : start, from);
      const high = Math.min(gap.end, wordAfter ? wordAfter.start : end, end);
      if (high - low <= settings.cutPausesOver) continue;
      const cutFrom = low + settings.leavePause / 2;
      const cutTo = high - settings.leavePause / 2;
      if (cutTo - cutFrom < 0.05) continue;
      if (cutFrom - from > 0.02) keep.push({ start: round3(from), end: round3(cutFrom) });
      counted.pauses += 1;
      counted.seconds += cutTo - cutFrom;
      from = cutTo;
    }
    if (end - from > 0.02) keep.push({ start: round3(from), end: round3(end) });
  }
  return keep;
}

interface Section {
  label: string | null;
  first: number;
  last: number;
}

/**
 * The sections of the recording, as word indexes: the hook takes, then the body, or the
 * whole recording as one. `drop` holds the words that are never kept: the creator saying
 * "hook two" or "body", and anything said before the first hook.
 */
export function sectionsOf(
  words: Word[],
  settings: CleanupSettings,
): { sections: Section[]; drop: number[] } {
  const whole = { sections: [{ label: null, first: 0, last: words.length - 1 }], drop: [] };
  if (settings.hooks === "none" || words.length === 0) return whole;

  if (settings.hooks === "said") {
    const markers = findMarkers(words);
    const hooks = markers.filter((marker) => marker.kind === "hook").slice(0, MAX_HOOKS);
    if (hooks.length === 0) return whole;
    const drop: number[] = [];
    for (const marker of markers) {
      for (let index = marker.first; index <= marker.last; index++) drop.push(index);
    }
    // Whatever was said before the first hook (counting in, "rolling") is not kept.
    for (let index = 0; index < hooks[0].first; index++) drop.push(index);
    const body = markers.find(
      (marker) => marker.kind === "body" && marker.first > hooks[hooks.length - 1].first,
    );
    const sections: Section[] = [];
    hooks.forEach((hook, at) => {
      const nextMarker = markers.find((marker) => marker.first > hook.last);
      let last = nextMarker ? nextMarker.first - 1 : words.length - 1;
      // With no "body" said, the last hook ends at the end of its first sentence.
      if (!nextMarker) {
        let index = hook.last + 1;
        while (
          index < last &&
          !(
            /[.!?…]["'”’)]*$/.test(words[index].text) ||
            words[index + 1].start - words[index].end >= TAKE_GAP
          )
        ) {
          index++;
        }
        last = Math.min(last, index);
      }
      sections.push({
        label: `hook${String(at + 1).padStart(2, "0")}`,
        first: hook.last + 1,
        last,
      });
    });
    const lastHook = sections[sections.length - 1];
    const bodyFirst = body ? body.last + 1 : lastHook.last + 1;
    if (bodyFirst <= words.length - 1) {
      sections.push({ label: "body", first: bodyFirst, last: words.length - 1 });
    }
    return { sections: sections.filter((section) => section.first <= section.last), drop };
  }

  // "count": the first takes, split at long pauses, are the hooks.
  const sections: Section[] = [];
  let first = 0;
  for (let index = 0; index < words.length && sections.length < settings.hookCount; index++) {
    const ends = index + 1 >= words.length || words[index + 1].start - words[index].end >= TAKE_GAP;
    if (ends) {
      sections.push({
        label: `hook${String(sections.length + 1).padStart(2, "0")}`,
        first,
        last: index,
      });
      first = index + 1;
    }
  }
  if (first < words.length) sections.push({ label: "body", first, last: words.length - 1 });
  return sections.length > 1 ? { sections, drop: [] } : whole;
}

/**
 * The whole plan for one recording: what is kept of it, as one cleaned video or as a file
 * per hook take plus the body. `pauses` are what the toolkit's silence detection heard.
 * Retakes are looked for inside each take only, so hook takes that open alike are all kept.
 */
export function planCleanup(args: {
  words: Word[];
  pauses: Range[];
  duration: number;
  settings: CleanupSettings;
}): CleanupPlan {
  const { words, settings, duration } = args;
  const pauses = [...args.pauses].sort((a, b) => a.start - b.start);
  const kept = new Array<boolean>(words.length).fill(true);
  const { sections, drop } = sectionsOf(words, settings);
  for (const index of drop) kept[index] = false;
  let retakes = 0;
  let retakeSeconds = 0;
  if (settings.retakes) {
    for (const section of sections) {
      const own = words.slice(section.first, section.last + 1);
      for (const retake of findRetakes(own)) {
        const first = section.first + retake.first;
        const last = section.first + retake.last;
        for (let index = first; index <= last; index++) kept[index] = false;
        retakes += 1;
        const next = words[last + 1];
        retakeSeconds += (next ? next.start : words[last].end) - words[first].start;
      }
    }
  }
  const counted = { pauses: 0, seconds: 0 };
  const bounds = { start: 0, end: duration };
  const parts: CleanupPart[] = sections
    .map((section) => ({
      label: section.label,
      keep: keepOf(
        words,
        runsOf(kept, section.first, section.last),
        pauses,
        settings,
        bounds,
        counted,
      ),
    }))
    .filter((part) => total(part.keep) >= 0.3);
  const hooks = parts.filter((part) => part.label?.startsWith("hook")).length;
  return {
    parts: hooks > 0 ? parts : parts.map((part) => ({ ...part, label: null })),
    before: round3(duration),
    after: round3(parts.reduce((sum, part) => sum + total(part.keep), 0)),
    pauses: counted.pauses,
    pauseSeconds: round3(counted.seconds),
    retakes,
    retakeSeconds: round3(retakeSeconds),
    hooks,
  };
}

/** "Took out 12 long pauses (18 s) and 2 retakes (9 s). Split out 3 hook takes." */
export function cleanupSentence(
  plan: Pick<CleanupPlan, "pauses" | "pauseSeconds" | "retakes" | "retakeSeconds" | "hooks">,
): string {
  const seconds = (value: number) => `${Math.max(1, Math.round(value))} s`;
  const out: string[] = [];
  if (plan.pauses > 0) {
    out.push(
      `${plan.pauses} long ${plan.pauses === 1 ? "pause" : "pauses"} (${seconds(plan.pauseSeconds)})`,
    );
  }
  if (plan.retakes > 0) {
    out.push(
      `${plan.retakes} ${plan.retakes === 1 ? "retake" : "retakes"} (${seconds(plan.retakeSeconds)})`,
    );
  }
  const took =
    out.length > 0 ? `Took out ${out.join(" and ")}.` : "No long pauses or retakes to take out.";
  return plan.hooks > 0
    ? `${took} Split out ${plan.hooks} hook ${plan.hooks === 1 ? "take" : "takes"} and the body.`
    : took;
}
