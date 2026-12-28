/**
 * The language spoken in a team's videos, which every transcript listens for.
 *
 * Left to itself, the speech model guesses the language from a video's first 30 seconds.
 * A talk that opens on music or an intro was once heard as Welsh, and its transcript
 * never finished. So a team says which language its videos are in (English unless it
 * picks another), and every step that hears a video is told it. A team whose videos are
 * in many languages can choose to have it detected each time instead.
 */

export type SpokenLanguage = { code: string; name: string };

/** The setting that leaves the language to the speech model, video by video. */
export const DETECT_LANGUAGE = "auto";

/** The language a team's videos are heard in until it picks another. */
export const DEFAULT_SPOKEN_LANGUAGE = "en";

/**
 * The languages the speech model (Whisper, run by the toolkit with faster-whisper) can be
 * told, by name. Its codes, not ours: it refuses any other, so a translation code such as
 * "pt-BR" cannot be sent.
 */
export const SPOKEN_LANGUAGES: SpokenLanguage[] = [
  { code: "af", name: "Afrikaans" },
  { code: "sq", name: "Albanian" },
  { code: "am", name: "Amharic" },
  { code: "ar", name: "Arabic" },
  { code: "hy", name: "Armenian" },
  { code: "as", name: "Assamese" },
  { code: "az", name: "Azerbaijani" },
  { code: "ba", name: "Bashkir" },
  { code: "eu", name: "Basque" },
  { code: "be", name: "Belarusian" },
  { code: "bn", name: "Bengali" },
  { code: "bs", name: "Bosnian" },
  { code: "br", name: "Breton" },
  { code: "bg", name: "Bulgarian" },
  { code: "my", name: "Burmese" },
  { code: "yue", name: "Cantonese" },
  { code: "ca", name: "Catalan" },
  { code: "zh", name: "Chinese" },
  { code: "hr", name: "Croatian" },
  { code: "cs", name: "Czech" },
  { code: "da", name: "Danish" },
  { code: "nl", name: "Dutch" },
  { code: "en", name: "English" },
  { code: "et", name: "Estonian" },
  { code: "fo", name: "Faroese" },
  { code: "fi", name: "Finnish" },
  { code: "fr", name: "French" },
  { code: "gl", name: "Galician" },
  { code: "ka", name: "Georgian" },
  { code: "de", name: "German" },
  { code: "el", name: "Greek" },
  { code: "gu", name: "Gujarati" },
  { code: "ht", name: "Haitian Creole" },
  { code: "ha", name: "Hausa" },
  { code: "haw", name: "Hawaiian" },
  { code: "he", name: "Hebrew" },
  { code: "hi", name: "Hindi" },
  { code: "hu", name: "Hungarian" },
  { code: "is", name: "Icelandic" },
  { code: "id", name: "Indonesian" },
  { code: "it", name: "Italian" },
  { code: "ja", name: "Japanese" },
  { code: "jw", name: "Javanese" },
  { code: "kn", name: "Kannada" },
  { code: "kk", name: "Kazakh" },
  { code: "km", name: "Khmer" },
  { code: "ko", name: "Korean" },
  { code: "lo", name: "Lao" },
  { code: "la", name: "Latin" },
  { code: "lv", name: "Latvian" },
  { code: "ln", name: "Lingala" },
  { code: "lt", name: "Lithuanian" },
  { code: "lb", name: "Luxembourgish" },
  { code: "mk", name: "Macedonian" },
  { code: "mg", name: "Malagasy" },
  { code: "ms", name: "Malay" },
  { code: "ml", name: "Malayalam" },
  { code: "mt", name: "Maltese" },
  { code: "mi", name: "Maori" },
  { code: "mr", name: "Marathi" },
  { code: "mn", name: "Mongolian" },
  { code: "ne", name: "Nepali" },
  { code: "no", name: "Norwegian" },
  { code: "nn", name: "Nynorsk" },
  { code: "oc", name: "Occitan" },
  { code: "ps", name: "Pashto" },
  { code: "fa", name: "Persian" },
  { code: "pl", name: "Polish" },
  { code: "pt", name: "Portuguese" },
  { code: "pa", name: "Punjabi" },
  { code: "ro", name: "Romanian" },
  { code: "ru", name: "Russian" },
  { code: "sa", name: "Sanskrit" },
  { code: "sr", name: "Serbian" },
  { code: "sn", name: "Shona" },
  { code: "sd", name: "Sindhi" },
  { code: "si", name: "Sinhala" },
  { code: "sk", name: "Slovak" },
  { code: "sl", name: "Slovenian" },
  { code: "so", name: "Somali" },
  { code: "es", name: "Spanish" },
  { code: "su", name: "Sundanese" },
  { code: "sw", name: "Swahili" },
  { code: "sv", name: "Swedish" },
  { code: "tl", name: "Tagalog" },
  { code: "tg", name: "Tajik" },
  { code: "ta", name: "Tamil" },
  { code: "tt", name: "Tatar" },
  { code: "te", name: "Telugu" },
  { code: "th", name: "Thai" },
  { code: "bo", name: "Tibetan" },
  { code: "tr", name: "Turkish" },
  { code: "tk", name: "Turkmen" },
  { code: "uk", name: "Ukrainian" },
  { code: "ur", name: "Urdu" },
  { code: "uz", name: "Uzbek" },
  { code: "vi", name: "Vietnamese" },
  { code: "cy", name: "Welsh" },
  { code: "yi", name: "Yiddish" },
  { code: "yo", name: "Yoruba" },
];

/** The steps that hear what is said in a video, and so take the spoken language. */
export const HEARING_STEPS = new Set(["media-transcribe", "video-caption", "media-generate-ass"]);

/** Whether a setting is one a team may save: a language above, or detect each time. */
export function isSpokenLanguage(code: string): boolean {
  return code === DETECT_LANGUAGE || SPOKEN_LANGUAGES.some((language) => language.code === code);
}

/** The language a team's videos are heard in, or null when it is detected each time. */
export function spokenLanguageOf(setting: string | undefined): string | null {
  if (setting === undefined || !isSpokenLanguage(setting)) return DEFAULT_SPOKEN_LANGUAGE;
  return setting === DETECT_LANGUAGE ? null : setting;
}

/** A language's name, from its code. */
export function spokenLanguageName(code: string): string {
  return SPOKEN_LANGUAGES.find((language) => language.code === code)?.name ?? code;
}

/**
 * A step's settings with the team's spoken language added, for a step that hears a
 * video. A language the step sets itself wins, and so do words it already has (a
 * caption step given a video's words hears nothing).
 */
export function withSpokenLanguage(
  stepId: string,
  input: Record<string, unknown>,
  setting: string | undefined,
): Record<string, unknown> {
  if (!HEARING_STEPS.has(stepId)) return input;
  if (input.language !== undefined && input.language !== "") return input;
  if (input.segments !== undefined) return input;
  const language = spokenLanguageOf(setting);
  return language ? { ...input, language } : input;
}
