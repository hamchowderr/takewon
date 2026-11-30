import { z } from "zod";
import { defineStep } from "../../define";

const PIECE_TYPES = [
  "lower_third",
  "title",
  "keyword",
  "stat",
  "chapter",
  "follow",
  "quote",
  "transition",
  "logo",
  "big_text",
  "graph",
  "doodle",
  "checklist",
  "cards",
  "wall",
  "phone",
  "orbit",
  "ransom",
  "waveform",
] as const;
export const ZOOM_STYLES = [
  "punch",
  "through",
  "dolly",
  "pop",
  "inset",
  "paper",
  "pullout",
] as const;
export const SPEAKER_STYLES = ["echo", "focus", "lineup", "layers", "double"] as const;
export const DOODLE_SHAPES = ["crown", "star", "heart", "arrow", "burst", "circle"] as const;
const window = { start: z.number().min(0).optional(), duration: z.number().positive().optional() };
// In the order the toolkit lists them.
/**
 * Every sound the toolkit has, in its order (its sound files, sorted): the nine every style
 * uses, and the ones sound kits swap in for them (SoundKit by Soundza, CC0).
 */
export const TOOLKIT_SOUNDS = [
  "accelerating-cinematic-riser",
  "aggressive-braam",
  "airy-shimmer-riser",
  "bamboo-swoosh-3",
  "bright-notification-chime",
  "bubble-pop-ui-tap",
  "camera-shutter-snap",
  "cinematic-braam",
  "cinematic-tension-riser",
  "clean-mouth-pop",
  "click",
  "cute-ui-confirm",
  "deep-bass-thump",
  "digital-click",
  "digital-glitch-hit",
  "ding",
  "drop-1",
  "fast-ascend-riser",
  "fast-cloth-swish",
  "fast-cloth-whoosh",
  "filtered-sci-fi-riser",
  "glass-ding",
  "glitchy-digital-hit",
  "glitchy-robotic-whoosh",
  "hit-4",
  "impact",
  "light-rope-whoosh",
  "low-bubble-pop",
  "mouse-click-crisp",
  "muffled-sub-drop",
  "party-popper-pop-with-air-rush",
  "plastic-swipe-whoosh",
  "pop",
  "punch-swish",
  "riser",
  "sci-fi-glitch-blip",
  "sci-fi-success-chime",
  "select-1",
  "short-pop",
  "slide",
  "sliding-trailer-whoosh",
  "soft-ui-button-click",
  "soft-ui-tap",
  "space-swoosh",
  "swipe-ui-transition",
  "thud",
  "tick-1",
  "tick",
  "toggle-1",
  "ui-click",
  "warm-piano-bell",
  "whoosh",
] as const;
export type ToolkitSound = (typeof TOOLKIT_SOUNDS)[number];
const SOUNDS = TOOLKIT_SOUNDS;
const text = z.string().max(200);

/** The kinds of fill-in field a block can have (the toolkit's blocks.py FIELD_KINDS). */
export const BLOCK_FIELD_KINDS = [
  "text",
  "number",
  "color",
  "font",
  "image",
  "items",
  "logo",
] as const;
export type BlockFieldKind = (typeof BLOCK_FIELD_KINDS)[number];

/**
 * A motion piece sent as its own HTML: one <style> at the top level, plain CSS animation,
 * `{{field}}` fill-ins. The toolkit checks it (no scripts, nothing fetched) before drawing
 * it, so a new effect needs no toolkit release. See docs/video/motion.md "Blocks" there.
 */
export const blockSchema = z.object({
  name: z.string().max(80).optional(),
  html: z.string().min(1).max(200_000),
  /** Its length when none is given, in seconds. */
  seconds: z.number().min(0.3).max(600).optional(),
  /** The sound it plays as it comes in; none when left out. */
  sound: z.enum(SOUNDS).nullable().optional(),
  fields: z
    .array(
      z.object({
        name: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
        kind: z.enum(BLOCK_FIELD_KINDS).optional(),
        label: z.string().max(80).optional(),
        default: z.union([z.string(), z.number(), z.array(z.string())]).optional(),
        optional: z.boolean().optional(),
      }),
    )
    .max(40)
    .default([]),
});
export type ToolkitBlock = z.input<typeof blockSchema>;
export type BlockFieldValue = string | number | string[];

/**
 * Only in Chowderr's toolkit fork (docs/video/motion.md there). Not listed as a step: the
 * Add Motion Graphics and Add Sound Effects steps place the pieces and sounds and send this.
 */
export const videoMotion = defineStep({
  keptFields: ["mask_url"],
  id: "video-motion",
  category: "video",
  title: "Motion graphics",
  description:
    "Draws designed motion pieces (names, titles, numbers, chapter cards, follow cards, transitions, a logo, big words, a rising graph, doodles, a tick list, comment cards, a photo wall, a phone, pictures circling the speaker, cut-out letters, a sound wave) and sound effects onto a video at the times given. Pieces can sit behind the speaker, who can get a hand-drawn or sticker outline, and the camera can punch in, push through, push into the room, pop the speaker out of a card, put them on a picture or on paper, or pull the video back onto a picture. Speaker effects drawn from the cut-out: copies of the speaker fanning out (echo) or in a row (lineup), a rack focus, the shot pulled apart into layers, and a double exposure with a picture.",
  endpoint: "/v1/video/motion",
  method: "POST",
  output: "file",
  primaryInput: "video_url",
  input: z.object({
    video_url: z.string().url(),
    pieces: z
      .array(
        z.object({
          // "block": a piece sent as its own HTML in `block`, filled in from `fields`.
          type: z.enum([...PIECE_TYPES, "block"]),
          block: blockSchema.optional(),
          fields: z
            .record(
              z.string(),
              z.union([z.string().max(2000), z.number(), z.array(z.string().max(200)).max(12)]),
            )
            .optional(),
          start: z.number().min(0),
          duration: z.number().positive().optional(),
          title: text.optional(),
          subtitle: text.optional(),
          // A link, or a pointer to one of the team's uploads, swapped for a link when sent.
          image: z.string().min(1).optional(),
          // Pictures for a photo wall, a phone or pictures circling the speaker.
          images: z.array(z.string().url()).min(1).max(9).optional(),
          sound: z.enum(SOUNDS).nullable().optional(),
          // "behind" draws the piece between the background and the speaker.
          layer: z.enum(["front", "behind"]).optional(),
          items: z.array(z.string().max(60)).max(6).optional(),
          shape: z.enum(DOODLE_SHAPES).optional(),
          // Big words: tall serif masthead (default) or chrome letters.
          look: z.enum(["masthead", "glass"]).optional(),
          // How a lower third, title, chapter, follow card, quote or logo is laid out (the toolkit refuses one a type lacks).
          design: z
            .enum([
              "accent",
              "band",
              "bar",
              "big",
              "box",
              "card",
              "center",
              "corner",
              "dark",
              "frame",
              "full",
              "line",
              "news",
              "outline",
              "pill",
              "stack",
              "sting",
              "underline",
            ])
            .optional(),
          x: z.number().min(0).max(100).optional(),
          y: z.number().min(0).max(100).optional(),
        }),
      )
      .max(120)
      .default([]),
    sounds: z
      .array(
        z.object({
          sound: z.enum(SOUNDS),
          at: z.number().min(0),
          volume: z.number().min(0).max(2).optional(),
        }),
      )
      .max(400)
      .default([]),
    style: z
      .object({
        look: z.enum(["bold", "clean", "editorial", "neon"]).optional(),
        accent: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        text: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        font: z
          .string()
          .regex(/^[A-Za-z0-9 ._-]{1,60}$/)
          .optional(),
      })
      .optional(),
    // The speaker's cut-out (/v1/video/cutout), kept per video. Without one the toolkit
    // makes it for behind pieces and outlines, and hands it back.
    mask_url: z.string().url().optional(),
    outlines: z
      .array(
        z.object({
          ...window,
          // A hand-drawn line just outside the speaker (default), or a thick sticker ring.
          style: z.enum(["sketch", "sticker"]).optional(),
          color: z
            .string()
            .regex(/^#[0-9a-fA-F]{6}$/)
            .optional(),
          width: z.number().min(0.3).max(4).optional(),
        }),
      )
      .max(50)
      .optional(),
    zooms: z
      .array(
        z.object({
          start: z.number().min(0),
          duration: z.number().positive(),
          style: z.enum(ZOOM_STYLES).optional(),
          // An inset takes 0.25 to 1 (the speaker's size); the rest 1 to 2.5.
          scale: z.number().min(0.25).max(2.5).optional(),
          focus_y: z.number().min(0).max(1).optional(),
          // The picture an inset or pull-out sits on.
          image: z.string().url().optional(),
        }),
      )
      .max(200)
      .optional(),
    // Short moments drawn from the speaker's cut-out, under everything else.
    speaker: z
      .array(
        z.object({
          style: z.enum(SPEAKER_STYLES),
          start: z.number().min(0),
          duration: z.number().positive().optional(),
          count: z.number().int().min(1).max(6).optional(),
          color: z
            .string()
            .regex(/^#[0-9a-fA-F]{6}$/)
            .optional(),
          // focus: the room goes soft (default) or the speaker does.
          target: z.enum(["room", "speaker"]).optional(),
          // double: the picture that shows through the speaker.
          image: z.string().url().optional(),
        }),
      )
      .max(50)
      .optional(),
    sound_volume: z.number().min(0).max(2).optional(),
    piece_sounds: z.boolean().optional(),
    webhook_url: z.string().url().optional(),
    id: z.string().optional(),
  }),
});
