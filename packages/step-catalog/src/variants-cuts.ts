import { z } from "zod";
import { StepSetupError, type FileFacts, type MediaFacts, type Pause } from "./define";
import {
  type Disclosure,
  DISCLOSURE_CHOICES,
  findDisclosure,
  holdsDisclosure,
  KEEP_DISCLOSURE,
  withDisclosure,
} from "./disclosure";
import { composeParts } from "./editing-parts";

const { opt, VIDEO_OUT, choice, seconds, silent } = composeParts;

type Option = { option: string; argument?: string | number };

/** A stretch of one input: from `start` to `end` seconds, or all of it when unset. */
export interface Piece {
  input: number;
  start?: number;
  end?: number;
}

/** Two digits, so codes sort: 1 gives "01". */
export const two = (value: number) => String(value).padStart(2, "0");

/** Pieces that follow on from each other in the same input become one. */
export function mergePieces(pieces: Piece[]): Piece[] {
  const merged: Piece[] = [];
  for (const piece of pieces) {
    const last = merged[merged.length - 1];
    if (
      last &&
      last.input === piece.input &&
      last.end !== undefined &&
      piece.start !== undefined &&
      Math.abs(last.end - piece.start) < 0.001
    ) {
      merged[merged.length - 1] = { ...last, end: piece.end };
    } else merged.push({ ...piece });
  }
  return merged;
}

/**
 * The point nearest `target` that is in a pause, when one is within `reach` seconds:
 * `target` itself when it is already in one, else the middle of the nearest pause.
 * `target` when no pause is near enough.
 */
export function snapToPause(target: number, pauses: Pause[] | undefined, reach = 1.5): number {
  let best: { at: number; distance: number } | null = null;
  for (const pause of pauses ?? []) {
    if (target >= pause.start && target <= pause.end) return target;
    const distance = target < pause.start ? pause.start - target : target - pause.end;
    if (distance <= reach && (!best || distance < best.distance)) {
      best = { at: (pause.start + pause.end) / 2, distance };
    }
  }
  return best ? best.at : target;
}

/**
 * Where a cut that must end by `target` ends: `target` when it falls in a pause, else
 * just into the last pause that starts within `reach` seconds before it, so the cut ends
 * after a word rather than in one. `target` when there is no such pause.
 */
export function endBefore(target: number, pauses: Pause[] | undefined, reach = 3): number {
  let best: number | null = null;
  for (const pause of pauses ?? []) {
    if (target >= pause.start && target <= pause.end) return target;
    if (pause.start < target && pause.start >= target - reach) {
      best = Math.min(target, pause.start + Math.min(0.25, (pause.end - pause.start) / 2));
    }
  }
  return best ?? target;
}

/** Where speech starts again after the pause nearest `target`, or `target` itself. */
function startAfter(target: number, pauses: Pause[] | undefined, reach = 1.5): number {
  let best: { at: number; distance: number } | null = null;
  for (const pause of pauses ?? []) {
    const distance =
      target < pause.start ? pause.start - target : target > pause.end ? target - pause.end : 0;
    if (distance <= reach && (!best || distance < best.distance)) {
      best = { at: Math.max(pause.start, pause.end - 0.2), distance };
    }
  }
  return best ? best.at : target;
}

/**
 * Builds one compose request that joins pieces of the inputs into several videos at once,
 * each fitted to `size`. Every input is read once and shared between the videos.
 */
export function joinRequest(args: {
  urls: string[];
  facts: (MediaFacts | undefined)[];
  size: [number, number];
  rate: number;
  outputs: Piece[][];
  /** Options for each input, such as how much of it to read. */
  inputOptions?: (Option[] | undefined)[];
  /** Fade the sound out over the last moment of each video. */
  fadeOut?: boolean;
}): Record<string, unknown> {
  const [w, h] = args.size;
  const pieces = args.outputs.map(mergePieces);
  const uses = args.urls.map(() => 0);
  for (const list of pieces) for (const piece of list) uses[piece.input] += 1;
  const lengthOf = (piece: Piece) => {
    const end = piece.end ?? args.facts[piece.input]?.duration;
    return end === undefined ? undefined : end - (piece.start ?? 0);
  };

  const filters: string[] = [];
  const taken = args.urls.map(() => 0);
  args.urls.forEach((_, index) => {
    const count = uses[index];
    if (count === 0) return;
    const names = (kind: string) =>
      Array.from({ length: count }, (__, use) => `[${kind}${index}x${use}]`).join("");
    filters.push(
      `[${index}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${args.rate},format=yuv420p,split=${count}${names("v")}`,
    );
    if (!silent(args.facts[index])) {
      filters.push(
        `[${index}:a]aresample=48000,aformat=channel_layouts=stereo,asplit=${count}${names("a")}`,
      );
    }
  });

  let made = 0;
  const outputs = pieces.map((list, at) => {
    const parts = list.map((piece) => {
      const use = taken[piece.input]++;
      const n = made++;
      const range = [
        ...(piece.start !== undefined ? [`start=${seconds(piece.start)}`] : []),
        ...(piece.end !== undefined ? [`end=${seconds(piece.end)}`] : []),
      ].join(":");
      filters.push(
        `[v${piece.input}x${use}]${range ? `trim=${range},` : ""}setpts=PTS-STARTPTS[p${n}]`,
      );
      if (silent(args.facts[piece.input])) {
        const length = lengthOf(piece);
        if (length === undefined) {
          throw new StepSetupError(
            "One of the videos has no sound and its length could not be read.",
          );
        }
        filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${seconds(length)}[q${n}]`);
      } else {
        filters.push(
          `[a${piece.input}x${use}]${range ? `atrim=${range},` : ""}asetpts=PTS-STARTPTS[q${n}]`,
        );
      }
      return n;
    });
    const total = list.reduce<number | undefined>((sum, piece) => {
      const length = lengthOf(piece);
      return sum === undefined || length === undefined ? undefined : sum + length;
    }, 0);
    const fade = args.fadeOut && total !== undefined && total > 1;
    filters.push(
      `${parts.map((n) => `[p${n}][q${n}]`).join("")}concat=n=${parts.length}:v=1:a=1[o${at}][s${at}${fade ? "raw" : ""}]`,
    );
    if (fade) filters.push(`[s${at}raw]afade=t=out:st=${seconds(total! - 0.3)}:d=0.3[s${at}]`);
    return { options: [opt("-map", `[o${at}]`), opt("-map", `[s${at}]`), ...VIDEO_OUT] };
  });

  return {
    inputs: args.urls.map((file, index) => ({
      file_url: file,
      ...(args.inputOptions?.[index] ? { options: args.inputOptions[index] } : {}),
    })),
    filters: filters.map((filter) => ({ filter })),
    outputs,
  };
}

// Hook and ending variants -----------------------------------------------------------

const HOOK_FIELDS = ["hook_2_url", "hook_3_url", "hook_4_url", "hook_5_url"] as const;
const ENDING_FIELDS = ["ending_2_url", "ending_3_url"] as const;
/** Every hook and ending take, for a base cut that is only the body. */
export const ALL_HOOK_FIELDS = ["hook_1_url", ...HOOK_FIELDS] as const;
export const ALL_ENDING_FIELDS = ["ending_1_url", ...ENDING_FIELDS] as const;

/** What the base cut holds: its own hook and ending, or only the body between them. */
export const BASE_CUTS = ["has its own hook and ending", "is only the body"] as const;
export const BODY_ONLY = BASE_CUTS[1];

const setLinks = (blanks: Record<string, unknown>, fields: readonly string[]) =>
  fields.filter((field) => typeof blanks[field] === "string" && blanks[field] !== "");

/**
 * The hook and ending takes a step uses. With a base cut that has its own hook and ending,
 * takes 2 on are swapped in for them; with a base cut that is only the body, every take
 * goes around it, from take 1.
 */
export function takesOf(blanks: Record<string, unknown>): {
  bodyOnly: boolean;
  hooks: string[];
  endings: string[];
} {
  const bodyOnly = blanks.base_cut === BODY_ONLY;
  return bodyOnly
    ? {
        bodyOnly,
        hooks: setLinks(blanks, ALL_HOOK_FIELDS),
        endings: setLinks(blanks, ALL_ENDING_FIELDS),
      }
    : { bodyOnly, hooks: setLinks(blanks, HOOK_FIELDS), endings: setLinks(blanks, ENDING_FIELDS) };
}

/** How many hooks and endings the step pairs up, counting the base cut's own. */
export function pairCounts(blanks: Record<string, unknown>): [number, number] {
  const { bodyOnly, hooks, endings } = takesOf(blanks);
  return bodyOnly
    ? [hooks.length, Math.max(1, endings.length)]
    : [1 + hooks.length, 1 + endings.length];
}

/** The codes of every hook and ending pair, in the order the videos are made. */
export function variantCodes(hooks: number, endings: number): string[] {
  const codes: string[] = [];
  for (let hook = 1; hook <= hooks; hook++) {
    for (let ending = 1; ending <= endings; ending++) codes.push(`h${two(hook)}_c${two(ending)}`);
  }
  return codes;
}

/**
 * Where the base cut's own opening ends and its own ending starts, moved into the nearest
 * pause so a swapped take never starts or stops mid-word. With no other endings, the base
 * runs to its end.
 */
export function variantCuts(args: {
  duration: number;
  openingSeconds: number;
  endingSeconds: number;
  hasOtherEndings: boolean;
  pauses?: Pause[];
}): { openingEnd: number; endingStart: number } {
  const { duration } = args;
  const openingEnd = snapToPause(Math.min(args.openingSeconds, duration), args.pauses);
  const endingStart = args.hasOtherEndings
    ? snapToPause(Math.max(0, duration - args.endingSeconds), args.pauses)
    : duration;
  if (openingEnd < 0.2 || endingStart - openingEnd < 1) {
    throw new StepSetupError(
      "The base cut is too short for an opening and an ending this long. Shorten them in the step's settings.",
    );
  }
  return { openingEnd, endingStart };
}

// Length cuts ------------------------------------------------------------------------

/** "6, 15, 30" as lengths in seconds, without repeats, shortest first. */
export function parseLengths(value: string): number[] {
  return [
    ...new Set(
      value
        .split(",")
        .map((part) => Number(part.trim()))
        .filter((part) => Number.isInteger(part) && part >= 3 && part <= 600),
    ),
  ].sort((a, b) => a - b);
}

/**
 * The stretches of a video that make a cut of at most `target` seconds: its start up to a
 * pause, and with `keepEnding` its last seconds too (the call to action), also from a
 * pause. A video already that short is kept whole.
 */
export function lengthCut(args: {
  duration: number;
  target: number;
  keepEnding: number;
  pauses?: Pause[];
}): { start: number; end: number }[] {
  const { duration, target, pauses } = args;
  if (target >= duration - 0.05) return [{ start: 0, end: duration }];
  if (args.keepEnding > 0 && args.keepEnding <= target - 1) {
    const endingStart = startAfter(duration - args.keepEnding, pauses);
    const room = target - (duration - endingStart);
    if (room >= 1) {
      const end = endBefore(room, pauses);
      if (end >= endingStart) return [{ start: 0, end: duration }];
      return [
        { start: 0, end },
        { start: endingStart, end: duration },
      ];
    }
  }
  return [{ start: 0, end: endBefore(target, pauses) }];
}

/**
 * A length cut that keeps the paid-ad disclosure: the plain cut when it already holds the
 * whole line, else a cut that much shorter with the line put back where it is said.
 */
export function lengthCutKeeping(args: {
  duration: number;
  target: number;
  keepEnding: number;
  pauses?: Pause[];
  disclosure: Disclosure | null;
}): { start: number; end: number }[] {
  const plain = lengthCut(args);
  const { disclosure } = args;
  if (!disclosure) return plain;
  const keep = { input: 0, start: disclosure.start, end: disclosure.end };
  const pieces = plain.map((part) => ({ input: 0, ...part }));
  if (holdsDisclosure(pieces, keep)) return plain;
  const said = disclosure.end - disclosure.start;
  if (said > args.target - 1) {
    throw new StepSetupError(
      `The paid-ad disclosure takes ${Math.ceil(said)} seconds, too long to keep in a ${args.target} second cut. Take ${args.target} out of the lengths, or turn off keeping the disclosure.`,
    );
  }
  const shorter = lengthCut({ ...args, target: args.target - said });
  return mergePieces(
    withDisclosure(
      shorter.map((part) => ({ input: 0, ...part })),
      keep,
      "in order",
    ),
  ).map((piece) => ({ start: piece.start ?? 0, end: piece.end ?? args.duration }));
}

/**
 * Each video with the paid-ad disclosure kept: one that holds none of the lines found in
 * its inputs gets the base cut's line (or the first found) straight after its hook.
 * `found` is the line found in each input, in input order.
 */
export function keepDisclosures(outputs: Piece[][], found: (Disclosure | null)[]): Piece[][] {
  const first = found[0] ? 0 : found.findIndex(Boolean);
  if (first === -1) return outputs;
  const line = found[first]!;
  return outputs.map((pieces) => {
    const holds = found.some(
      (one, input) =>
        one !== null &&
        pieces.some((piece) => piece.input === input) &&
        holdsDisclosure(pieces, { input, start: one.start, end: one.end }),
    );
    if (holds) return pieces;
    return mergePieces(
      withDisclosure(pieces, { input: first, start: line.start, end: line.end }, 1),
    );
  });
}

/** The settings that say whether a step keeps the disclosure, and how it is worded. */
export const disclosureBlanks = (keep: boolean) => ({
  disclosure: choice(
    DISCLOSURE_CHOICES,
    "Whether every cut keeps the line where a paid creator says it is an ad, such as \u201cpaid partnership with\u2026\u201d or \u201c#ad\u201d. It is found in what they say, so each video is transcribed first.",
  )
    .default(keep ? KEEP_DISCLOSURE : DISCLOSURE_CHOICES[1])
    .meta({ title: "Paid-ad disclosure" }),
  disclosure_words: z
    .string()
    .max(200)
    .optional()
    .describe(
      "How the creator says it, when they word it their own way, such as \u201cBoots sent me this\u201d",
    )
    .meta({ title: "Disclosure as said" }),
});

/** The disclosure heard in each file setting, in the order given. */
export function disclosuresIn(
  facts: FileFacts,
  fields: string[],
  said: string | undefined,
): (Disclosure | null)[] {
  return fields.map((field) => {
    const words = facts[field]?.words;
    return words ? findDisclosure(words, said) : null;
  });
}

// Song teasers -------------------------------------------------------------------------

/** "0:45, 1:30" or "45, 90" as seconds, in the order given. */
export function parseStarts(value: string | undefined): number[] {
  if (!value?.trim()) return [];
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const pieces = part.split(":").map(Number);
      return pieces.reduce((total, piece) => total * 60 + piece, 0);
    })
    .filter((start) => Number.isFinite(start) && start >= 0);
}

/** "from0m45s" for 45 seconds: a code that says where a teaser starts. */
export function startCode(start: number): string {
  const whole = Math.floor(start);
  return `from${Math.floor(whole / 60)}m${two(whole % 60)}s`;
}
