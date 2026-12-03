import { Agent } from "@mastra/core/agent";
import { z } from "zod";
import { env } from "../../lib/env";
import { onTeamKey, TEAM_KEY } from "./team-key";

/**
 * Copying the look of a sample video once, for the dashboard's saved looks
 * (convex/looks.ts there). The toolkit takes a sheet of six frames from the sample, and a
 * small copy of it, and the dashboard already knows its size, length and camera cuts. With
 * LOOK_MODEL set (a model that watches video, such as Gemini) the model watches the copy;
 * otherwise CHAT_MODEL reads the sheet. Either way it looks one time and says how the
 * picture is filled, graded and captioned, and where a caption sits, so the dashboard can
 * measure the caption's exact colours from the pixels there. The dashboard reads
 * that as a saved look, and the Match A Saved Look step uses it with plain FFmpeg from then
 * on, so this is asked once per look, never once per video.
 */

export const lookRequest = z.object({
  /** The sheet of frames, a picture the toolkit made. */
  sheet: z.string().url().max(4000),
  /** A small copy of the sample (its first minute), for a model that watches video. */
  video: z.string().url().max(4000).optional(),
  /** What the team called the file, to say in the answer. */
  name: z.string().max(300),
  width: z.number().int().positive().max(20_000),
  height: z.number().int().positive().max(20_000),
  duration: z.number().nonnegative().max(1_000_000),
  shotSeconds: z.number().nonnegative().max(1_000_000).nullable(),
  /** The motion styles to name the closest of, for an edit style copied from the sample. */
  styles: z
    .array(
      z.object({ id: z.string().max(60), name: z.string().max(60), bestFor: z.string().max(200) }),
    )
    .max(40)
    .optional(),
});

export type LookRequest = z.infer<typeof lookRequest>;

export const LOOK_INSTRUCTIONS = `You study the look of a sample video for a video dashboard, once, so the dashboard can put other videos into the same look with plain FFmpeg. You never edit video.

You are given either the sample itself (its first minute, made small) or one picture of six frames spread over it, three across and two down, in order. You are also told the sample's size, length and how long its shots last.

Your answer is read by a program, so answer with one JSON object and nothing else: no words before or after it, no code fence. Its fields:
- "fill": how the picture fills the frame. "crop" when the footage fills the frame edge to edge; "blur" when a blurred, enlarged copy of the footage sits behind a smaller sharp copy; "bars" when there are solid bars (black or one colour) above and below, or at the sides.
- "brightness": -0.3 to 0.3, how much brighter (+) or darker (-) than ordinary camera footage. 0 when it looks ordinary.
- "contrast": 0.6 to 1.6. 1 is ordinary; above 1 is punchier, deeper shadows and brighter highlights; below 1 is flatter, faded.
- "saturation": 0 to 2. 1 is ordinary; 0 is black and white; above 1 is more vivid.
- "warmth": -1 to 1. 0 is neutral; above 0 is warmer, more orange; below 0 is cooler, more blue.
- "captions": null when no words are burned into the frames. Otherwise an object:
  - "effect": "highlight" (the word being said is a different colour), "karaoke" (words fill with colour), "word_by_word" (one word shows at a time), "underline", or "classic" (plain lines).
  - "position": "top", "middle" or "bottom".
  - "size": "small", "medium" or "large", for how tall the letters are against the frame.
  - "bold" and "all_caps": true or false.
  - "words_per_line": how many words show at once, 1 to 8.
  - "font": the kind of letters: "sans", "serif", "condensed", "rounded", "handwritten" or "display" (heavy, playful letters).
  - "font_name": the font's name when you are sure of it, else null.
  - "box": true when the words sit on a solid box or band of colour; "box_color" its hex colour.
  - "pop": true when each caption or word pops in (grows from small) rather than just appearing.
  - "dimmed": true when the words not yet said are drawn dimmer than the word being said.
  - "text_color", "word_color" (the picked-out word) and "outline_color": hex colours such as "#FFFFFF".
  - "outline": true when the letters have an outline or a strong shadow.
  - "box_2d": [top, left, bottom, right] of the caption at one moment it is clearly on screen, in thousandths of the frame (0 to 1000): round the box when there is one, else round the words.
  - "at": the seconds into the video of that moment, when you watched the video. "frame": which of the six frames (1 to 6) it is on, when you looked at the picture.
- "notes": one or two plain sentences on the look, for the team to read, such as how it is framed and what stands out. No advice.
- "plays": how the edit plays, so the team can copy it as an edit style. An object:
  - "graphics": how often motion graphics (titles, cards, big words, lower thirds, numbers) come up: "none", "few" (now and then) or "many" (on most lines).
  - "graphics_style": the id of the motion style in the list you are given that is closest to the graphics you see, or null when there are none or you are given no list.
  - "behind": true when big words sit behind the person, between them and the background.
  - "punch_ins": true when the picture zooms in on the person between or on lines.
  - "broll": how often other footage (cutaways, stock, screen shots) replaces the person: "none", "some" or "lots". "broll_look": "window" when it shows in a box over the person, else "full".
  - "music": true when music plays under the voice, false when not. null when you only see pictures.
  - "sounds": sound effects (whooshes, pops, hits) on cuts and graphics: "none", "light" or "heavy". null when you only see pictures.

Judge only from what you can see. Small differences from ordinary footage are 0 or 1: only set a number away from ordinary when the difference is clear. Titles, logos and stickers that stay put are not captions.`;

/** Request-context key: true when the model is sent the video itself, on LOOK_MODEL. */
export const LOOK_WATCHES = "lookWatches";

let lookModel: () => string | undefined = () => env.LOOK_MODEL;

/** For tests: stand in for LOOK_MODEL. Pass nothing to undo. */
export function useLookModelForTests(stand?: { model: string | undefined }): void {
  lookModel = stand ? () => stand.model : () => env.LOOK_MODEL;
}

/** Whether this server has a model that watches video for Copy its look. */
export const lookWatchesVideo = () => Boolean(lookModel());

/** Seeing is the work here, not long thinking: low effort reads a picture as well. */
export const LOOK_EFFORT = "low" as const;

export const lookAgent = new Agent({
  id: "look",
  name: "Copy a look",
  description: "Studies a sheet of frames from a sample video once, to save its look.",
  instructions: LOOK_INSTRUCTIONS,
  model: ({ requestContext }) => {
    const key = requestContext.get(TEAM_KEY);
    const model = requestContext.get(LOOK_WATCHES) === true && lookModel();
    return onTeamKey(model || env.CHAT_MODEL, typeof key === "string" ? key : null);
  },
  defaultOptions: {
    providerOptions: {
      anthropic: { thinking: { type: "adaptive" }, effort: LOOK_EFFORT },
    },
  },
});

const seconds = (value: number) => `${Math.round(value * 10) / 10} seconds`;

/** What the model is told along with the sheet, or along with the video when `watching`. */
export function lookPrompt(request: LookRequest, watching = false): string {
  const lines = [
    `Sample: ${request.name.trim() || "a video"}`,
    `Size: ${request.width} by ${request.height} pixels, ${seconds(request.duration)} long.`,
    request.shotSeconds
      ? `A new shot starts about every ${seconds(request.shotSeconds)}.`
      : "How long its shots last is not known.",
    watching
      ? `The video is the sample, made small: its first ${seconds(Math.min(60, request.duration))}.`
      : "The picture is six frames spread over it, three across and two down, in order.",
  ];
  if (request.styles?.length) {
    lines.push(
      "Motion styles to pick graphics_style from:",
      ...request.styles.map((style) => `- ${style.id}: ${style.name}, for ${style.bestFor}`),
    );
  }
  return lines.join("\n");
}
