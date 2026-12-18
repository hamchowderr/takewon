import { type ScoreParts, SCORE_PARTS, MAX_MOMENTS, type MomentPick } from "./moments";
import { type ChapterPick, MAX_CHAPTERS } from "./moments-chapters";

/**
 * Reads the model's answer, which should be JSON, sometimes wrapped in a code fence or
 * a sentence. Null when no JSON object is in it.
 */
export function readModelJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    // Sometimes the model answers, then adds a note or a corrected answer after it.
    // The last whole object that reads is its final word.
    const objects = jsonObjectsIn(body);
    for (let i = objects.length - 1; i >= 0; i--) {
      try {
        return JSON.parse(objects[i]);
      } catch {
        // Not JSON after all; try the one before.
      }
    }
    return null;
  }
}

/** Each top-level {...} in a text, braces inside strings aside. */
function jsonObjectsIn(text: string): string[] {
  const found: string[] = [];
  let depth = 0;
  let opened = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"' && depth > 0) inString = true;
    else if (char === "{") {
      if (depth === 0) opened = i;
      depth++;
    } else if (char === "}" && depth > 0) {
      depth--;
      if (depth === 0) found.push(text.slice(opened, i + 1));
    }
  }
  return found;
}

const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

/** A model's rating of one moment, kept only when all four parts are numbers. */
function scorePartsFrom(value: unknown): ScoreParts | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const parts: Partial<ScoreParts> = {};
  for (const key of SCORE_PARTS) {
    const n = typeof raw[key] === "string" ? Number(raw[key]) : raw[key];
    if (typeof n !== "number" || !Number.isFinite(n)) return undefined;
    parts[key] = Math.round(Math.max(1, Math.min(10, n)));
  }
  return parts as ScoreParts;
}

/** The moments in a model answer, keeping only well-formed ones. */
export function momentPicksFrom(answer: unknown): MomentPick[] {
  const list = (answer as { moments?: unknown } | null)?.moments;
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      const raw = item as { quote?: unknown; start?: unknown; end?: unknown } | null;
      const start = str(raw?.start, 1000);
      const end = str(raw?.end, 1000);
      const parts = scorePartsFrom((item as { score?: unknown })?.score);
      return {
        quote: str(raw?.quote, 8000),
        ...(start.trim() ? { start } : {}),
        ...(end.trim() ? { end } : {}),
        title: str((item as { title?: unknown })?.title, 200),
        why: str((item as { why?: unknown })?.why, 500),
        ...(parts ? { parts } : {}),
      };
    })
    .filter((pick) => pick.quote.trim() !== "" || (pick.start && pick.end))
    .slice(0, MAX_MOMENTS * 2);
}

/** The chapters in a model answer, keeping only well-formed ones. */
export function chapterPicksFrom(answer: unknown): ChapterPick[] {
  const list = (answer as { chapters?: unknown } | null)?.chapters;
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      const raw = item as { title?: unknown; opening?: unknown; bullets?: unknown } | null;
      return {
        title: str(raw?.title, 200),
        opening: str(raw?.opening, 1000),
        bullets: Array.isArray(raw?.bullets)
          ? raw.bullets.map((bullet) => str(bullet, 400)).filter(Boolean)
          : [],
      };
    })
    .slice(0, MAX_CHAPTERS * 2);
}
