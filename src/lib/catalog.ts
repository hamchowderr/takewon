import { getStep, type StepCategory } from "@takewon/step-catalog";

export const CATEGORY_LABELS: Record<StepCategory, string> = {
  video: "Video",
  audio: "Audio",
  media: "Media",
  image: "Image",
  recipe: "Recipes",
  team: "Your team's steps",
  ffmpeg: "Custom edits",
  code: "Code",
  storage: "Storage",
};

export const CATEGORY_ORDER: StepCategory[] = [
  "video",
  "audio",
  "media",
  "image",
  "recipe",
  "team",
  "ffmpeg",
  "code",
  "storage",
];

/**
 * Step pages whose address would otherwise name the tool the toolkit uses underneath. The
 * old address still works and moves to the new one.
 */
const PAGE_NAMES: Record<string, string> = { "ffmpeg-compose": "custom-edit" };

/** The address of a step's own page, such as /steps/custom-edit. */
export function stepHref(stepId: string): string {
  return `/steps/${PAGE_NAMES[stepId] ?? stepId}`;
}

/** The step a page address names, or undefined. */
export function stepIdOfPage(name: string): string | undefined {
  return Object.entries(PAGE_NAMES).find(([, page]) => page === name)?.[0];
}

/** A step's title, or its id when the catalog no longer has it. */
export function stepTitle(stepId: string): string {
  return getStep(stepId)?.title ?? stepId;
}

/** Turns a field name like "video_url" into "Video URL". */
export function fieldLabel(name: string): string {
  return name
    .split("_")
    .map((word, index) =>
      ["url", "id", "srt", "ass", "s3", "gcp", "mp3"].includes(word)
        ? word.toUpperCase()
        : index === 0
          ? word.charAt(0).toUpperCase() + word.slice(1)
          : word,
    )
    .join(" ");
}
