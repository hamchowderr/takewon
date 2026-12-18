import { wordKey, type Word } from "./moments";

// Retakes ------------------------------------------------------------------------------

// A gap this long between two words, in seconds, or a mark like a full stop or comma,
// is where a line can start again.
const LINE_GAP = 0.3;
// A take that is started again is at most this many words before the new start.
const MAX_TAKE_WORDS = 40;
// Words heard while starting again, which go when they sit between two takes.
const CUE_WORDS = new Set([
  "sorry",
  "again",
  "redo",
  "scratch",
  "cut",
  "wait",
  "hold",
  "on",
  "oops",
  "okay",
  "ok",
  "um",
  "uh",
  "let",
  "me",
  "try",
  "that",
  "start",
  "over",
  "one",
  "more",
  "time",
  "take",
  "from",
  "the",
  "top",
  "no",
  "so",
]);
const STRONG_CUES = new Set(["sorry", "again", "redo", "scratch", "cut", "oops", "over", "top"]);

/** Whether a new line can start at this word: the first, or after a gap or a mark. */
export function startsLine(words: Word[], index: number): boolean {
  if (index === 0) return true;
  const before = words[index - 1];
  return words[index].start - before.end >= LINE_GAP || /[.!?…,;:]["'”’)]*$/.test(before.text);
}

/** How many words two lines share in a row from their starts. */
function sharedStart(keys: string[], a: number, b: number, limit: number): number {
  let count = 0;
  while (count < limit && a + count < b && b + count < keys.length) {
    if (!keys[a + count] || keys[a + count] !== keys[b + count]) break;
    count++;
  }
  return count;
}

/** Longest run of words two lists have in the same order (not always side by side). */
function common(a: string[], b: string[]): number {
  const row = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = 0;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = a[i - 1] === b[j - 1] ? diagonal + 1 : Math.max(row[j], row[j - 1]);
      diagonal = above;
    }
  }
  return row[b.length];
}

/** The end of the line that starts at `from`: the word before the next line start. */
function lineEnd(words: Word[], from: number): number {
  let index = from;
  while (index + 1 < words.length && !startsLine(words, index + 1)) index++;
  return index;
}

export interface Retake {
  /** The words of the take that was dropped, as indexes, first and last. */
  first: number;
  last: number;
}

/**
 * The takes to drop: a line started again (its opening words said again at the start of a
 * later line) or said again in other words (most of its words again, in order, in the
 * line straight after it). The last take is the one kept. Short lines of starting-again
 * words ("sorry, again") between takes go too.
 */
export function findRetakes(words: Word[]): Retake[] {
  const keys = words.map((word) => wordKey(word.text));
  const dropped = new Array<boolean>(words.length).fill(false);
  const starts = words.map((_, index) => startsLine(words, index));
  const found: Retake[] = [];

  for (let next = 1; next < words.length; next++) {
    if (!starts[next] || !keys[next]) continue;
    // The nearest earlier line start that is still kept and that this line repeats.
    for (let take = next - 1; take >= Math.max(0, next - MAX_TAKE_WORDS); take--) {
      if (!starts[take] || dropped[take]) continue;
      const takeLength = next - take;
      const shared = sharedStart(keys, take, next, 3);
      const nextEnd = lineEnd(words, next);
      const restarted = shared >= Math.min(3, takeLength) && shared >= 2;
      // Most of the take's words, in order, said again in the next line.
      const rephrased =
        !restarted &&
        takeLength >= 4 &&
        takeLength <= 25 &&
        lineEnd(words, take) === next - 1 &&
        keys[take] === keys[next] &&
        common(keys.slice(take, next), keys.slice(next, nextEnd + 1)) / takeLength >= 0.7;
      if (restarted || rephrased) {
        for (let index = take; index < next; index++) dropped[index] = true;
        found.push({ first: take, last: next - 1 });
        break;
      }
    }
  }

  // Starting-again words left between a dropped take and the line after it.
  for (let index = 0; index < words.length; index++) {
    if (!starts[index] || dropped[index]) continue;
    const end = lineEnd(words, index);
    const line = keys.slice(index, end + 1).filter(Boolean);
    const afterDrop = index > 0 && dropped[index - 1];
    if (
      afterDrop &&
      line.length > 0 &&
      line.length <= 6 &&
      line.every((key) => CUE_WORDS.has(key)) &&
      line.some((key) => STRONG_CUES.has(key))
    ) {
      for (let at = index; at <= end; at++) dropped[at] = true;
      found.push({ first: index, last: end });
    }
  }
  return found.sort((a, b) => a.first - b.first);
}

// Hook takes ---------------------------------------------------------------------------

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  to: 2,
  too: 2,
  three: 3,
  four: 4,
  for: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
};

function numberOf(key: string | undefined): number | null {
  if (!key) return null;
  if (/^[1-9]$/.test(key)) return Number(key);
  return NUMBER_WORDS[key] ?? null;
}

export interface Marker {
  kind: "hook" | "body";
  /** The marker's own words, which are cut out. */
  first: number;
  last: number;
}

/**
 * Where the creator says which take comes next: "hook one", "hook 2", "hook number three",
 * "second hook", then "body" (or "main part"). Only at the start of a line, so a hook
 * talked about in passing is not a marker.
 */
export function findMarkers(words: Word[]): Marker[] {
  const keys = words.map((word) => wordKey(word.text));
  const markers: Marker[] = [];
  for (let index = 0; index < words.length; index++) {
    if (!startsLine(words, index)) continue;
    const [a, b, c] = [keys[index], keys[index + 1], keys[index + 2]];
    if (a === "hook" && numberOf(b) !== null) {
      markers.push({ kind: "hook", first: index, last: index + 1 });
    } else if (a === "hook" && b === "number" && numberOf(c) !== null) {
      markers.push({ kind: "hook", first: index, last: index + 2 });
    } else if (numberOf(a) !== null && b === "hook" && !/^[1-9]$/.test(a)) {
      markers.push({ kind: "hook", first: index, last: index + 1 });
    } else if (
      (a === "body" || (a === "main" && (b === "part" || b === "body"))) &&
      lineEnd(words, index) - index <= 2
    ) {
      markers.push({ kind: "body", first: index, last: lineEnd(words, index) });
    } else if (a === "the" && b === "body" && lineEnd(words, index) - index <= 2) {
      markers.push({ kind: "body", first: index, last: lineEnd(words, index) });
    }
  }
  return markers;
}
