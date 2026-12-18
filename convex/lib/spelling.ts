import { ConvexError } from "convex/values";

/**
 * Words to spell right: names and terms a team's videos use ("Claude Code", a guest's
 * name) that speech recognition would otherwise mishear. They live in the team's brand
 * kit (brandKits.ts teamSpelling), and every toolkit job that hears speech gets them
 * (jobs.dispatch). The toolkit hands
 * them to Whisper as hints, which take at most half its context, so the list stays short.
 */
export const MAX_SPELLING = 50;
export const MAX_SPELLING_LENGTH = 50;

/** The list as saved: one entry per line typed, trimmed, blanks and repeats left out. */
export function checkedSpelling(input: readonly string[] | undefined): string[] {
  const kept: string[] = [];
  for (const raw of input ?? []) {
    const word = raw.trim().replace(/\s+/g, " ");
    if (!word || kept.some((each) => each.toLowerCase() === word.toLowerCase())) continue;
    if (word.length > MAX_SPELLING_LENGTH) {
      throw new ConvexError({
        code: "invalid_input",
        message: `Keep each word to spell right to ${MAX_SPELLING_LENGTH} characters: "${word.slice(0, 20)}…" is longer.`,
      });
    }
    kept.push(word);
  }
  if (kept.length > MAX_SPELLING) {
    throw new ConvexError({
      code: "invalid_input",
      message: `Keep up to ${MAX_SPELLING} words to spell right.`,
    });
  }
  return kept;
}
