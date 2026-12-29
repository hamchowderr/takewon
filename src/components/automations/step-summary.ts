import { madeWords } from "@takewon/automation-core";
import type { StepDefinition } from "@takewon/step-catalog";

/** What a step's file setting takes, in a person's words. */
const TAKES: Record<string, string> = {
  video_url: "a video",
  video_urls: "several videos",
  audio_url: "audio",
  audio_urls: "several audio files",
  image_url: "a picture",
  image_urls: "several pictures",
  media_url: "a video or audio file",
  file_url: "a file",
  url: "a web page",
};

/** Where a crop slice sits across the picture, as said. */
function across(share: number): string {
  if (share <= 0.05) return "the left edge";
  if (share >= 0.95) return "the right edge";
  if (share > 0.4 && share < 0.6) return "the middle";
  return share < 0.5 ? "left of the middle" : "right of the middle";
}

const seconds = (value: unknown) => `${Number(value)}s`;

/** The edit some steps make with their settings as they stand, in one sentence. */
const EDITS: Record<string, (input: Record<string, unknown>) => string> = {
  "video-trim": ({ start, end }) => {
    if (start && end) return `Keeps ${String(start)} to ${String(end)}.`;
    if (start) return `Keeps ${String(start)} to the end.`;
    if (end) return `Keeps the start to ${String(end)}.`;
    return "Keeps the whole video until a start or an end is set.";
  },
  "recipe-clip": ({ start, end }) => `Keeps ${seconds(start)} to ${seconds(end)}.`,
  "recipe-crop-vertical": ({ shape, across: share, width }) => {
    const [w, h] = String(shape).split(":").map(Number);
    const height = Math.round((Number(width) * h) / w / 2) * 2;
    return `Cuts a ${String(shape)} slice from ${across(Number(share))}, as tall as the video, and makes it ${Number(width)} by ${height}.`;
  },
  "video-caption": (input) => {
    const style = (input.settings as { style?: string } | undefined)?.style;
    return `Writes what is said on the video${style ? `, ${style.replace(/_/g, " ")} style` : ""}.`;
  },
};

/**
 * A step in plain words: what goes in, what comes out, and for some steps the edit its
 * settings make. Settings not filled in count at their defaults.
 */
export function stepSummary(
  step: StepDefinition,
  input: Record<string, unknown>,
): { takes: string; gives: string; edit: string | null } {
  const field = step.listInput?.field ?? step.primaryInput;
  const takes = field ? (TAKES[field] ?? "a file") : "only its settings";
  // Defaults filled in; the file itself does not matter to the sentence.
  const parsed = step.input.safeParse({
    ...(field ? { [field]: "https://x.test/a" } : {}),
    ...input,
  });
  const settings = parsed.success ? (parsed.data as Record<string, unknown>) : input;
  // A recipe is one FFmpeg job and makes one file, unless it names a file for each of
  // several outputs, such as one per length.
  const several =
    step.output === "files" &&
    (step.category !== "recipe" || (step.outputLabels !== undefined && !step.labelsFollow));
  const made = step.id === "recipe-crop-vertical" ? String(settings.shape) : madeWords(step.id);
  const gives =
    step.output === "json"
      ? "details the next steps can use"
      : `${several ? "several files" : "one file"}${made ? `, ${made}` : ""}`;
  const edit = EDITS[step.id];
  return { takes, gives, edit: edit ? edit(settings) : null };
}
