import type { BlockFieldValue } from "@takewon/step-catalog";

import { blockOf, blockPiece } from "./block";
import type { PieceBody, PieceInput, StyleEntry } from "./types";

/**
 * Previews: an effect drawn on a few seconds of one of the team's own videos, so they see it
 * on footage like theirs. The video is first cut down to PREVIEW_SECONDS, then the effect is
 * laid on that short copy by the toolkit's motion step.
 */

export const PREVIEW_SECONDS = 6;
/** When the effect comes in on the short copy, so a moment of the plain video shows first. */
export const PREVIEW_START = 0.6;

/** Words that fill an effect's inputs in a preview. */
export const SAMPLE_WORDS = {
  title: "Ana Silva",
  subtitle: "Host",
  words: "Big idea",
  number: "40%",
  items: ["Plan it", "Film it", "Post it"],
} as const;

export type PreviewPlan =
  { ok: true; input: Record<string, unknown> } | { ok: false; reason: string };

/** Kinds a preview can be made for today; the rest say why not. */
export const PREVIEW_KINDS = ["piece", "transition", "camera_move", "sound"] as const;

function sampleFor(inputs: PieceInput[]): Record<string, unknown> {
  const fill: Record<string, unknown> = {};
  if (inputs.includes("title")) fill.title = SAMPLE_WORDS.title;
  else if (inputs.includes("number")) fill.title = SAMPLE_WORDS.number;
  else if (inputs.includes("words")) fill.title = SAMPLE_WORDS.words;
  if (inputs.includes("subtitle")) fill.subtitle = SAMPLE_WORDS.subtitle;
  else if (inputs.includes("number") && inputs.includes("words")) fill.subtitle = "more views";
  if (inputs.includes("items")) fill.items = [...SAMPLE_WORDS.items];
  return fill;
}

/** Sample values for a block's fields that have no default: words for words, a list for lists. */
function sampleFields(entry: StyleEntry): Record<string, BlockFieldValue> {
  const values: Record<string, BlockFieldValue> = {};
  for (const field of blockOf(entry)?.fields ?? []) {
    if (field.default !== undefined) continue;
    const kind = field.kind ?? "text";
    if (kind === "items") values[field.name] = [...SAMPLE_WORDS.items];
    else if (kind === "number") values[field.name] = 40;
    else if (kind === "text") values[field.name] = field.optional ? "" : SAMPLE_WORDS.title;
  }
  return values;
}

const NO_PICTURES =
  "This effect shows pictures, so its preview needs pictures of yours. Try it in an automation instead.";

/**
 * What the motion step is sent to preview `entry` on `videoUrl` (the short copy), or why a
 * preview cannot be made. `style` is the team's motion style (accent, text colour, font).
 */
export function previewPlan(
  entry: StyleEntry,
  videoUrl: string,
  style: Record<string, unknown> = {},
): PreviewPlan {
  const base = { video_url: videoUrl, ...(Object.keys(style).length ? { style } : {}) };
  const body = entry.body as Partial<PieceBody> & { toolkit?: { sound?: string } };
  const start = PREVIEW_START;

  if (entry.kind === "sound") {
    const sound = body.toolkit?.sound;
    if (!sound) return { ok: false, reason: "This sound has no sound file to play." };
    return { ok: true, input: { ...base, sounds: [{ sound, at: start }] } };
  }
  if (!(PREVIEW_KINDS as readonly string[]).includes(entry.kind)) {
    return { ok: false, reason: "Previews of this kind of effect are not ready yet." };
  }

  const block = blockOf(entry);
  if (block) {
    const pictures = (block.fields ?? []).some(
      (field) =>
        (field.kind === "image" || field.kind === "logo") &&
        field.default === undefined &&
        !field.optional,
    );
    if (pictures) return { ok: false, reason: NO_PICTURES };
    const piece = blockPiece(entry, { start, fields: sampleFields(entry) });
    return { ok: true, input: { ...base, pieces: [piece] } };
  }

  const type = body.toolkit?.type;
  const options = (body.toolkit as { options?: Record<string, unknown> } | undefined)?.options;
  const inputs = body.inputs ?? [];
  if (inputs.includes("images") || inputs.includes("logo"))
    return { ok: false, reason: NO_PICTURES };
  const seconds = Math.min(body.seconds ?? 3, PREVIEW_SECONDS - start - 0.4);

  if (type === "zoom") {
    return {
      ok: true,
      input: { ...base, zooms: [{ ...options, start, duration: Math.max(0.6, seconds) }] },
    };
  }
  if (type === "outline") {
    return {
      ok: true,
      input: { ...base, outlines: [{ ...options, start, duration: Math.max(1, seconds) }] },
    };
  }
  if (!type) return { ok: false, reason: "This effect has nothing for the toolkit to draw." };
  return {
    ok: true,
    input: {
      ...base,
      pieces: [{ type, start, duration: seconds, ...options, ...sampleFor(inputs) }],
    },
  };
}

/**
 * The FFmpeg compose request that cuts a video down to PREVIEW_SECONDS for a preview, from
 * `from` seconds in, with its short side at 720 pixels.
 */
export function previewCutRequest(videoUrl: string, from: number): Record<string, unknown> {
  return {
    inputs: [{ file_url: videoUrl, options: [{ option: "-ss", argument: Math.max(0, from) }] }],
    filters: [{ filter: "[0:v]scale='if(gt(iw,ih),-2,720)':'if(gt(iw,ih),720,-2)'[v]" }],
    outputs: [
      {
        options: [
          { option: "-map", argument: "[v]" },
          { option: "-map", argument: "0:a?" },
          { option: "-t", argument: PREVIEW_SECONDS },
          { option: "-c:v", argument: "libx264" },
          { option: "-preset", argument: "veryfast" },
          { option: "-crf", argument: 26 },
          { option: "-c:a", argument: "aac" },
          { option: "-b:a", argument: "96k" },
          { option: "-movflags", argument: "+faststart" },
        ],
      },
    ],
  };
}

/** Where in a video of `duration` seconds the preview starts: a little in, past any intro. */
export function previewFrom(duration: number): number {
  if (duration <= PREVIEW_SECONDS + 1) return 0;
  return Math.round(Math.min(duration * 0.2, duration - PREVIEW_SECONDS - 0.5) * 10) / 10;
}
