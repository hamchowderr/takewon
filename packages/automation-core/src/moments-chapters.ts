import { clock, findQuote, sentencesOf, type Word } from "./moments";

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function numberOr(value: unknown, fallback: number): number {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : fallback;
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;

// ---------------------------------------------------------------------------------------
// Chapters

export const MAX_CHAPTERS = 30;
// YouTube asks for chapters of at least 10 seconds, the first at 0:00.
export const MIN_CHAPTER_SECONDS = 10;

export interface ChapterSettings {
  /** How many chapters at most; 0 lets the model decide from the video. */
  count: number;
  /** Bullets of show notes under each chapter. */
  bullets: number;
}

export function chapterSettings(input: Record<string, unknown>): ChapterSettings {
  return {
    count: Math.round(clamp(numberOr(input.count, 0), 0, MAX_CHAPTERS)),
    bullets: Math.round(clamp(numberOr(input.bullets, 3), 0, 6)),
  };
}

/** What the model hands back for one chapter. */
export interface ChapterPick {
  title: string;
  /** The first words of the chapter, exactly as said. */
  opening: string;
  bullets: string[];
}

export interface Chapter {
  start: number;
  title: string;
  bullets: string[];
}

/**
 * Places the model's chapters on the timeline: each one starts at the sentence its
 * opening words are in, found word for word after the chapter before. A chapter whose
 * opening is not in the transcript, or that starts too soon after the last, is left out.
 * The first always starts at 0:00.
 */
export function planChapters(
  words: Word[],
  picks: ChapterPick[],
  settings: ChapterSettings,
  duration?: number,
): { chapters: Chapter[]; dropped: number } {
  const sentences = sentencesOf(words);
  const chapters: Chapter[] = [];
  let dropped = 0;
  let from = 0;
  const limit = settings.count > 0 ? settings.count : MAX_CHAPTERS;
  for (const pick of picks) {
    if (chapters.length >= limit) break;
    const clean = {
      title: pick.title.trim().slice(0, 100),
      bullets: pick.bullets
        .map((bullet) => bullet.trim().slice(0, 300))
        .filter(Boolean)
        .slice(0, settings.bullets),
    };
    if (!clean.title) {
      dropped++;
      continue;
    }
    if (chapters.length === 0) {
      chapters.push({ start: 0, ...clean });
      const found = findQuote(words, pick.opening);
      if (found) from = found.first + 1;
      continue;
    }
    const found = findQuote(words, pick.opening, from);
    if (!found) {
      dropped++;
      continue;
    }
    const sentence = sentences.find((s) => s.first <= found.first && found.first <= s.last);
    const start = words[sentence ? Math.max(sentence.first, from) : found.first].start;
    const previous = chapters[chapters.length - 1];
    const tooLate = duration !== undefined && duration - start < MIN_CHAPTER_SECONDS;
    if (start - previous.start < MIN_CHAPTER_SECONDS || tooLate) {
      dropped++;
      continue;
    }
    chapters.push({ start: round3(start), ...clean });
    from = found.first + 1;
  }
  return { chapters, dropped };
}

/** The chapter list as YouTube reads it in a description: "0:00 Welcome". */
export function youtubeChapters(chapters: Chapter[]): string {
  return chapters.map((chapter) => `${clock(chapter.start)} ${chapter.title}`).join("\n");
}

/** Show notes in Markdown: a heading per chapter with its time and bullets. */
export function showNotes(chapters: Chapter[], title?: string): string {
  const parts = title ? [`# ${title}`, ""] : [];
  for (const chapter of chapters) {
    parts.push(`## ${clock(chapter.start)} ${chapter.title}`);
    for (const bullet of chapter.bullets) parts.push(`- ${bullet}`);
    parts.push("");
  }
  return parts.join("\n").trimEnd() + "\n";
}
