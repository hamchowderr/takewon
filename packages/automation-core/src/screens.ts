/**
 * Slides that can't be read on a phone. The toolkit's /v1/video/screens says every few
 * seconds whether a video shows a camera shot, a slide, or a slide crowded with small text
 * (a busy slide). A tall clip shows a wide slide at a third of the phone's height, so a busy
 * slide's text is too small to read there. Best Moments set to skip them tells the model to
 * pick elsewhere and leaves out any moment that is mostly on one.
 */

import type { Span } from "./moments";

export type ScreenKind = "camera" | "slide" | "busy_slide";

/** What the toolkit saw, one letter a frame: c camera, s slide, b busy slide. */
export interface ScreenMap {
  /** Seconds between frames; frame i is at i * every. */
  every: number;
  kinds: string;
}

const LETTERS: Record<ScreenKind, string> = { camera: "c", slide: "s", busy_slide: "b" };

/** Seconds between frames asked for. */
export const SCREENS_EVERY = 2;
// A Convex string holds far more, but a map past this many frames (about 8 hours) is cut.
const MAX_FRAMES = 15_000;

/** The toolkit's answer as a ScreenMap, or null when it is not one. */
export function screenMapFrom(result: unknown): ScreenMap | null {
  const answer = (result ?? {}) as { every?: unknown; frames?: unknown };
  if (typeof answer.every !== "number" || answer.every <= 0 || !Array.isArray(answer.frames)) {
    return null;
  }
  const kinds = answer.frames
    .slice(0, MAX_FRAMES)
    .map((frame) => LETTERS[(frame as { kind?: ScreenKind })?.kind ?? "camera"] ?? "c")
    .join("");
  return kinds ? { every: answer.every, kinds } : null;
}

/**
 * The stretches on busy slides, each frame counting for `every` seconds around it. Two
 * stretches a frame apart or less are one.
 */
export function crowdedStretches(map: ScreenMap): Span[] {
  const spans: Span[] = [];
  const half = map.every / 2;
  for (let i = 0; i < map.kinds.length; i++) {
    if (map.kinds[i] !== "b") continue;
    const start = Math.max(0, i * map.every - half);
    const end = i * map.every + half;
    const last = spans[spans.length - 1];
    if (last && start - last.end <= map.every) last.end = end;
    else spans.push({ start, end });
  }
  return spans.map(({ start, end }) => ({
    start: Math.round(start * 100) / 100,
    end: Math.round(end * 100) / 100,
  }));
}

/** True when at least half the frames from `start` to `end` are busy slides. */
export function mostlyCrowded(map: ScreenMap, span: Span): boolean {
  const first = Math.max(0, Math.ceil(span.start / map.every));
  const last = Math.min(map.kinds.length - 1, Math.floor(span.end / map.every));
  if (last < first) return false;
  let busy = 0;
  for (let i = first; i <= last; i++) if (map.kinds[i] === "b") busy++;
  return busy * 2 >= last - first + 1;
}

/**
 * The best `count` moments that are not mostly on busy slides, in their order, and how many
 * were left out for it. Without a map, the best `count`.
 */
export function keepReadable<T extends Span>(
  moments: T[],
  map: ScreenMap | null,
  count: number,
): { kept: T[]; crowded: number } {
  const kept: T[] = [];
  let crowded = 0;
  for (const moment of moments) {
    if (kept.length >= count) break;
    if (map && mostlyCrowded(map, moment)) crowded++;
    else kept.push(moment);
  }
  return { kept, crowded };
}

/** "2 were on slides too crowded to read on a phone." or null. */
export function crowdedWords(crowded: number): string | null {
  if (crowded === 0) return null;
  return `${crowded} ${crowded === 1 ? "moment was" : "moments were"} left out: on slides too crowded to read on a phone.`;
}
