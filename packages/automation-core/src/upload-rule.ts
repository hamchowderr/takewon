/**
 * Where an upload came from, as an upload trigger's "From" rule names it. "here" is a file
 * sent in takewon itself: from this computer, a link, or a chat app.
 */
export const UPLOAD_FROM = [
  "zoom",
  "microsoft",
  "google_meet",
  "google_drive",
  "dropbox",
  "onedrive",
  "here",
] as const;

export type UploadFrom = (typeof UPLOAD_FROM)[number];

/** The places a file can come from by itself, each named as the From rule names it. */
const FROM_APPS = new Set<string>(UPLOAD_FROM.filter((from) => from !== "here"));

/**
 * Whether an upload fits a trigger's rules: it came from the place named (any place when
 * none is), and its file name holds one of the words (any name when there are none), in
 * any case.
 */
export function fitsUploadRule(
  rule: { from?: UploadFrom; nameHas?: readonly string[] },
  upload: { source?: string; fileName: string },
): boolean {
  if (rule.from) {
    const from = upload.source && FROM_APPS.has(upload.source) ? upload.source : "here";
    if (from !== rule.from) return false;
  }
  const words = (rule.nameHas ?? []).map((word) => word.trim().toLowerCase()).filter(Boolean);
  if (words.length === 0) return true;
  const name = upload.fileName.toLowerCase();
  return words.some((word) => name.includes(word));
}

/** Whether a trigger has a rule at all, so it does not take every upload of its kind. */
export function hasUploadRule(rule: { from?: UploadFrom; nameHas?: readonly string[] }): boolean {
  return Boolean(rule.from) || (rule.nameHas ?? []).some((word) => word.trim() !== "");
}

/** Words typed with commas between them, as the "Name has" rule keeps them. */
export function nameWords(typed: string): string[] {
  return typed
    .split(",")
    .map((word) => word.trim())
    .filter(Boolean)
    .slice(0, 20);
}
