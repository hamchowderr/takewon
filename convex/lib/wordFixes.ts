/**
 * Fixing the words at an Approval step. An Approval set to let the reviewer fix the words
 * shows the words said in each file it was handed (the ones already known: see
 * knownWords.ts) and takes a fix for any of them. The fixed words are kept as that file's
 * words, so a Caption video step after it draws them, each at the time it was said. This
 * is how caption and lyric tools work: the words are checked before the captions are made.
 */
import {
  type AutomationNode,
  approvalSettings,
  type KnownWord,
  sourceKey,
} from "@takewon/automation-core";
import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { knownWordsFor } from "./knownWords";
import { incomingFiles } from "./stepFiles";
import { WORDS_PER_ROW } from "./moments";

// The most words one file shows to fix: a song or an episode of about an hour.
export const MAX_FIX_WORDS = 10_000;
// The longest a fixed word may be, so one fix cannot fill a caption line.
export const MAX_FIX_LENGTH = 60;

/** The words of one file the reviewer can fix. */
export interface FileWords {
  url: string;
  words: KnownWord[];
  /** The file the words are kept for, when the file has them whole (a song's cover art video: the song). */
  from?: string;
}

/** One fix: the word at `word` in file `file` (both counted from 0) now reads `text`. */
export interface WordFix {
  file: number;
  word: number;
  text: string;
}

/** The Approval step's node in its run. */
function nodeOf(run: Doc<"runs">, step: Doc<"runSteps">): AutomationNode | undefined {
  return (run.nodes as AutomationNode[]).find((candidate) => candidate.id === step.nodeId);
}

/**
 * The words said in each file an Approval step is shown, when it is set to let the
 * reviewer fix them. Files whose words are not known are left out. Null when the step
 * does not ask for it.
 */
export async function wordsToFix(
  ctx: QueryCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  files: string[],
): Promise<FileWords[] | null> {
  const node = nodeOf(run, step);
  if (!node || !approvalSettings(node.input).fixWords) return null;
  const steps = await ctx.db
    .query("runSteps")
    .withIndex("by_run", (q) => q.eq("runId", run._id))
    .take(200);
  const wholeFrom = new Map<string, string>();
  const known = await knownWordsFor(ctx, run, steps, files, wholeFrom);
  return files.flatMap((url) => {
    const words = known.get(url);
    if (!words || words.length === 0 || words.length > MAX_FIX_WORDS) return [];
    const from = wholeFrom.get(url);
    return [{ url, words, ...(from ? { from } : {}) }];
  });
}

/** The words with the fixes made. A fix that empties a word takes the word out. */
export function withFixes(files: FileWords[], fixes: WordFix[]): FileWords[] {
  return files.map((file, index) => {
    const mine = new Map(
      fixes.filter((fix) => fix.file === index).map((fix) => [fix.word, fix.text]),
    );
    if (mine.size === 0) return file;
    return {
      ...file,
      words: file.words.flatMap((word, at) => {
        const fix = mine.get(at);
        return fix === undefined ? [word] : splitWord(word, fix);
      }),
    };
  });
}

/**
 * A fixed word as the words typed in its place. When one heard word becomes several
 * ("made" fixed to "are made in"), its time is shared out by their letters, so each
 * lights up on its own and the captions keep their usual spacing.
 */
function splitWord(word: KnownWord, fix: string): KnownWord[] {
  const parts = fix.split(/\s+/).filter(Boolean);
  const letters = parts.reduce((sum, part) => sum + part.length, 0);
  const length = word.end - word.start;
  let start = word.start;
  return parts.map((text, index) => {
    const end =
      index === parts.length - 1
        ? word.end
        : Math.round((start + (length * text.length) / letters) * 1000) / 1000;
    const part = { text, start, end };
    start = end;
    return part;
  });
}

/** Whether every fix points at a word that is there, and reads as a word. */
export function fixesProblem(files: FileWords[], fixes: WordFix[]): string | null {
  for (const fix of fixes) {
    const file = files[fix.file];
    if (!file || !Number.isInteger(fix.word) || fix.word < 0 || fix.word >= file.words.length) {
      return "A fixed word is no longer in the file. Open the step again and fix it there.";
    }
    if (fix.text.length > MAX_FIX_LENGTH) {
      return `A fixed word can be ${MAX_FIX_LENGTH} letters at most.`;
    }
  }
  return null;
}

/**
 * Keeps the fixed words as each file's words, in place of any kept before, so the steps
 * after the approval read them. Only files with a fix are written.
 */
export async function keepFixedWords(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  fixes: WordFix[],
): Promise<void> {
  if (fixes.length === 0) return;
  const files = await wordsToFix(ctx, run, step, await filesShown(ctx, run, step));
  if (!files) return;
  const problem = fixesProblem(files, fixes);
  if (problem) throw new ConvexError({ code: "invalid_input", message: problem });
  const fixed = withFixes(files, fixes);
  for (const [index, file] of fixed.entries()) {
    if (!fixes.some((fix) => fix.file === index)) continue;
    // Kept for the file itself, so the next step reads them, and for the file its words
    // came from whole (a song for its cover art video), so later runs start from them too.
    const keys = new Set([sourceKey(file.url), ...(file.from ? [sourceKey(file.from)] : [])]);
    for (const source of keys) await keepWords(ctx, run.organizationId, source, file.words);
  }
}

/** Keeps a file's words in place of any kept before, in rows of WORDS_PER_ROW. */
async function keepWords(
  ctx: MutationCtx,
  organizationId: string,
  source: string,
  words: KnownWord[],
): Promise<void> {
  const old = await ctx.db
    .query("spokenWords")
    .withIndex("by_source", (q) => q.eq("organizationId", organizationId).eq("source", source))
    .collect();
  // The length of the file: from the words kept before, else the end of its last word.
  const duration = old[0]?.duration ?? words.at(-1)?.end ?? 0;
  for (const row of old) await ctx.db.delete(row._id);
  const parts = Math.max(1, Math.ceil(words.length / WORDS_PER_ROW));
  for (let part = 0; part < parts; part++) {
    await ctx.db.insert("spokenWords", {
      organizationId,
      source,
      duration,
      part,
      parts,
      words: words
        .slice(part * WORDS_PER_ROW, (part + 1) * WORDS_PER_ROW)
        .map((word) => ({ t: word.text, s: word.start, e: word.end })),
    });
  }
}

/** The files an Approval step is shown: those that reach it, as it will hand them on. */
export async function filesShown(
  ctx: QueryCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
): Promise<string[]> {
  const node = nodeOf(run, step);
  if (!node) return [];
  const steps = await ctx.db
    .query("runSteps")
    .withIndex("by_run", (q) => q.eq("runId", run._id))
    .take(200);
  return incomingFiles(node, run, new Map(steps.map((other) => [other.nodeId, other])));
}
