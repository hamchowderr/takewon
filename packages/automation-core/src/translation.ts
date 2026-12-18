/**
 * Translating what was said in a video, for subtitles and captions in other languages.
 *
 * A video is translated once per language, from the transcript it already has: the
 * transcript is cut into the same cues its own subtitles use, each cue's words are
 * translated, and the cue keeps its times. So a translation lines up with the video the
 * way the original subtitles do, and nothing is transcribed again. Each language is kept,
 * so captions, downloads and every later automation read it instead of paying again.
 */
import { captionCues, wrapCue, type Cue, type TimedPiece } from "./subtitles";

export type Language = {
  code: string;
  name: string;
  /**
   * The flag shown next to the name, as a flag-icons code (a country, or a region such
   * as "es-ct" or "gb-wls", or "arab" for the Arab League). A flag stands for a country,
   * not a language, so this is the country most tied to the language, and the name is
   * always shown with it. Null where no flag fits (Esperanto, Uyghur): a globe is shown.
   */
  flag: string | null;
};

/** The languages a video can be translated into (ones Claude translates well), by name. */
export const LANGUAGES: Language[] = [
  { code: "af", name: "Afrikaans", flag: "za" },
  { code: "sq", name: "Albanian", flag: "al" },
  { code: "am", name: "Amharic", flag: "et" },
  { code: "ar", name: "Arabic", flag: "arab" },
  { code: "hy", name: "Armenian", flag: "am" },
  { code: "as", name: "Assamese", flag: "in" },
  { code: "az", name: "Azerbaijani", flag: "az" },
  { code: "eu", name: "Basque", flag: "es-pv" },
  { code: "be", name: "Belarusian", flag: "by" },
  { code: "bn", name: "Bengali", flag: "bd" },
  { code: "bs", name: "Bosnian", flag: "ba" },
  { code: "bg", name: "Bulgarian", flag: "bg" },
  { code: "my", name: "Burmese", flag: "mm" },
  { code: "yue", name: "Cantonese", flag: "hk" },
  { code: "ca", name: "Catalan", flag: "es-ct" },
  { code: "ceb", name: "Cebuano", flag: "ph" },
  { code: "zh", name: "Chinese (Simplified)", flag: "cn" },
  { code: "zh-TW", name: "Chinese (Traditional)", flag: "tw" },
  { code: "hr", name: "Croatian", flag: "hr" },
  { code: "cs", name: "Czech", flag: "cz" },
  { code: "da", name: "Danish", flag: "dk" },
  { code: "nl", name: "Dutch", flag: "nl" },
  { code: "en", name: "English", flag: "us" },
  { code: "eo", name: "Esperanto", flag: null },
  { code: "et", name: "Estonian", flag: "ee" },
  { code: "fil", name: "Filipino", flag: "ph" },
  { code: "fi", name: "Finnish", flag: "fi" },
  { code: "fr", name: "French", flag: "fr" },
  { code: "fr-CA", name: "French (Canada)", flag: "ca" },
  { code: "gl", name: "Galician", flag: "es-ga" },
  { code: "ka", name: "Georgian", flag: "ge" },
  { code: "de", name: "German", flag: "de" },
  { code: "el", name: "Greek", flag: "gr" },
  { code: "gu", name: "Gujarati", flag: "in" },
  { code: "ht", name: "Haitian Creole", flag: "ht" },
  { code: "ha", name: "Hausa", flag: "ng" },
  { code: "haw", name: "Hawaiian", flag: "us" },
  { code: "he", name: "Hebrew", flag: "il" },
  { code: "hi", name: "Hindi", flag: "in" },
  { code: "hmn", name: "Hmong", flag: "la" },
  { code: "hu", name: "Hungarian", flag: "hu" },
  { code: "is", name: "Icelandic", flag: "is" },
  { code: "ig", name: "Igbo", flag: "ng" },
  { code: "id", name: "Indonesian", flag: "id" },
  { code: "ga", name: "Irish", flag: "ie" },
  { code: "it", name: "Italian", flag: "it" },
  { code: "ja", name: "Japanese", flag: "jp" },
  { code: "jv", name: "Javanese", flag: "id" },
  { code: "kn", name: "Kannada", flag: "in" },
  { code: "kk", name: "Kazakh", flag: "kz" },
  { code: "km", name: "Khmer", flag: "kh" },
  { code: "rw", name: "Kinyarwanda", flag: "rw" },
  { code: "ko", name: "Korean", flag: "kr" },
  { code: "ku", name: "Kurdish", flag: "iq-kr" },
  { code: "ky", name: "Kyrgyz", flag: "kg" },
  { code: "lo", name: "Lao", flag: "la" },
  { code: "la", name: "Latin", flag: "va" },
  { code: "lv", name: "Latvian", flag: "lv" },
  { code: "lt", name: "Lithuanian", flag: "lt" },
  { code: "lb", name: "Luxembourgish", flag: "lu" },
  { code: "mk", name: "Macedonian", flag: "mk" },
  { code: "mg", name: "Malagasy", flag: "mg" },
  { code: "ms", name: "Malay", flag: "my" },
  { code: "ml", name: "Malayalam", flag: "in" },
  { code: "mt", name: "Maltese", flag: "mt" },
  { code: "mi", name: "Maori", flag: "nz" },
  { code: "mr", name: "Marathi", flag: "in" },
  { code: "mn", name: "Mongolian", flag: "mn" },
  { code: "ne", name: "Nepali", flag: "np" },
  { code: "no", name: "Norwegian", flag: "no" },
  { code: "ny", name: "Nyanja (Chichewa)", flag: "mw" },
  { code: "or", name: "Odia", flag: "in" },
  { code: "ps", name: "Pashto", flag: "af" },
  { code: "fa", name: "Persian", flag: "ir" },
  { code: "pl", name: "Polish", flag: "pl" },
  { code: "pt-BR", name: "Portuguese (Brazil)", flag: "br" },
  { code: "pt", name: "Portuguese (Portugal)", flag: "pt" },
  { code: "pa", name: "Punjabi", flag: "in" },
  { code: "qu", name: "Quechua", flag: "pe" },
  { code: "ro", name: "Romanian", flag: "ro" },
  { code: "ru", name: "Russian", flag: "ru" },
  { code: "sm", name: "Samoan", flag: "ws" },
  { code: "gd", name: "Scottish Gaelic", flag: "gb-sct" },
  { code: "sr", name: "Serbian", flag: "rs" },
  { code: "st", name: "Sesotho", flag: "ls" },
  { code: "sn", name: "Shona", flag: "zw" },
  { code: "sd", name: "Sindhi", flag: "pk" },
  { code: "si", name: "Sinhala", flag: "lk" },
  { code: "sk", name: "Slovak", flag: "sk" },
  { code: "sl", name: "Slovenian", flag: "si" },
  { code: "so", name: "Somali", flag: "so" },
  { code: "es", name: "Spanish", flag: "es" },
  { code: "es-419", name: "Spanish (Latin America)", flag: "mx" },
  { code: "su", name: "Sundanese", flag: "id" },
  { code: "sw", name: "Swahili", flag: "tz" },
  { code: "sv", name: "Swedish", flag: "se" },
  { code: "tg", name: "Tajik", flag: "tj" },
  { code: "ta", name: "Tamil", flag: "in" },
  { code: "tt", name: "Tatar", flag: "ru" },
  { code: "te", name: "Telugu", flag: "in" },
  { code: "th", name: "Thai", flag: "th" },
  { code: "ti", name: "Tigrinya", flag: "er" },
  { code: "tr", name: "Turkish", flag: "tr" },
  { code: "tk", name: "Turkmen", flag: "tm" },
  { code: "uk", name: "Ukrainian", flag: "ua" },
  { code: "ur", name: "Urdu", flag: "pk" },
  { code: "ug", name: "Uyghur", flag: null },
  { code: "uz", name: "Uzbek", flag: "uz" },
  { code: "vi", name: "Vietnamese", flag: "vn" },
  { code: "cy", name: "Welsh", flag: "gb-wls" },
  { code: "fy", name: "Western Frisian", flag: "nl" },
  { code: "xh", name: "Xhosa", flag: "za" },
  { code: "yi", name: "Yiddish", flag: "il" },
  { code: "yo", name: "Yoruba", flag: "ng" },
  { code: "zu", name: "Zulu", flag: "za" },
];

const BY_CODE = new Map(LANGUAGES.map((language) => [language.code.toLowerCase(), language]));

/** The language with this code, or null for one not on the list. */
export function languageOf(code: string): Language | null {
  return BY_CODE.get(code.trim().toLowerCase()) ?? null;
}

/** A language's name for people, or the code itself when it is not on the list. */
export function languageName(code: string): string {
  return languageOf(code)?.name ?? code;
}

/** The cues a translation is made of: the same cues the original subtitles use. */
export function cuesToTranslate(pieces: TimedPiece[]): Cue[] {
  // One line per cue for the model; the line break is put back after translating.
  return captionCues(pieces).map((cue) => ({ ...cue, text: cue.text.replace(/\n/g, " ") }));
}

// Lines sent in one question: small enough that a long video's answer never runs out of
// room, large enough that the model sees the conversation around each line.
export const TRANSLATE_BATCH_LINES = 120;
export const TRANSLATE_BATCH_CHARS = 8_000;

/** Where the next batch of lines ends, starting at `from`. Always at least one line. */
export function nextBatchEnd(lines: string[], from: number): number {
  let chars = 0;
  let end = from;
  while (end < lines.length && end - from < TRANSLATE_BATCH_LINES) {
    chars += lines[end]!.length + 1;
    if (end > from && chars > TRANSLATE_BATCH_CHARS) break;
    end++;
  }
  return Math.max(end, Math.min(from + 1, lines.length));
}

/**
 * Reads the model's answer: a JSON list of translated lines, one for each line sent, in
 * order. Returns null when it is not that, so the batch can be asked again.
 */
export function readTranslatedLines(answer: string, count: number): string[] | null {
  const text = answer.trim();
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start === -1 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length !== count) return null;
  if (!parsed.every((line) => typeof line === "string")) return null;
  return (parsed as string[]).map((line) => line.replace(/\s+/g, " ").trim());
}

/** Translated lines back on their cues' times, wrapped for the screen like the original. */
export function translatedCues(cues: Cue[], lines: string[]): Cue[] {
  return cues.map((cue, index) => ({ ...cue, text: wrapCue(lines[index] ?? "") }));
}

/** A file name for a translated download: the file's title, the language, the format. */
export function translationFileName(
  title: string,
  code: string,
  format: "srt" | "vtt" | "txt",
): string {
  const safe = title
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return `${safe || "transcript"}.${code}.${format}`;
}
