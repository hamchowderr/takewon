import { z } from "zod";
import type { StepDefinition } from "./define";
import { duckedMix, MUSIC_UNDER_SPEECH } from "./ducking";
import { drawtextValue, recipeParts } from "./recipes-parts";

const {
  CENTRED,
  color,
  drawtext,
  LOGO_CORNERS,
  number,
  opt,
  recipe,
  request,
  STILL,
  text,
  textRecipe,
  url,
  whole,
} = recipeParts;

/**
 * Recipes: ready-made FFmpeg jobs with a few blanks to fill in. Each one sends a
 * request to /v1/ffmpeg/compose, so nobody has to write a filter graph by hand.
 * They are the compose examples from the NCA Toolkit's Postman collection, with the
 * sample values turned into blanks.
 */

/** The shapes Crop to vertical makes, as width:height. */
const CROP_SHAPES = ["9:16", "4:5", "1:1"] as const;

export const recipes: StepDefinition[] = [
  recipe({
    id: "recipe-join-videos",
    title: "Join videos into one",
    description:
      "Plays several videos one after another as a single video, re-encoding so clips of different kinds still join cleanly. Every video needs sound.",
    primaryInput: null,
    listInput: { field: "video_urls", itemKey: "video_url" },
    blanks: {
      video_urls: z
        .array(z.object({ video_url: z.string().url().describe("URL of one video") }))
        .min(2)
        .max(20)
        .describe("The videos, in the order they should play"),
    },
    toRequest: ({ video_urls }) => {
      const n = video_urls.length;
      const pads = video_urls.map((_, i) => `[${i}:v][${i}:a]`).join("");
      return request(
        video_urls.map((item) => item.video_url),
        [`${pads}concat=n=${n}:v=1:a=1[outv][outa]`],
        [
          opt("-map", "[outv]"),
          opt("-map", "[outa]"),
          opt("-c:v", "libx264"),
          opt("-crf", 21),
          opt("-preset", "veryfast"),
          opt("-c:a", "aac"),
          opt("-b:a", "128k"),
        ],
      );
    },
  }),
  recipe({
    id: "recipe-clip",
    title: "Take a clip",
    description: "Keeps one stretch of a video, from a start second to an end second.",
    primaryInput: "video_url",
    blanks: {
      video_url: url("The video to take the clip from"),
      start: number("Second the clip starts at", 0, 86400).default(10),
      end: number("Second the clip ends at", 0, 86400).default(15),
    },
    toRequest: ({ video_url, start, end }) =>
      request(
        [video_url],
        [
          `[0:v]trim=start=${start}:end=${end},setpts=PTS-STARTPTS[vout];[0:a]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS[aout]`,
        ],
        [
          opt("-map", "[vout]"),
          opt("-map", "[aout]"),
          opt("-c:v", "libx264"),
          opt("-preset", "veryfast"),
          opt("-c:a", "aac"),
        ],
      ),
  }),
  recipe({
    id: "recipe-crop-vertical",
    title: "Crop to vertical",
    description:
      "Cuts a tall slice out of a wide video and scales it up for Shorts, Reels and TikTok. The slice is as tall as the video, whatever its size, and sits in the middle unless you move it.",
    primaryInput: "video_url",
    blanks: {
      video_url: url("The wide video"),
      shape: z
        .enum(CROP_SHAPES)
        .default("9:16")
        .describe("Shape of the finished video: 9:16 tall, 4:5 portrait or 1:1 square"),
      across: number(
        "Where the slice sits across the picture: 0 the left edge, 0.5 the middle, 1 the right edge",
        0,
        1,
      ).default(0.5),
      width: whole("Width of the finished video, in pixels", 2, 4000).default(1080),
    },
    toRequest: (b) => {
      const [w, h] = b.shape.split(":").map(Number);
      // Even sides, which H.264 needs.
      const width = Math.round(b.width / 2) * 2;
      const height = Math.round((width * h) / w / 2) * 2;
      return request(
        [b.video_url],
        [
          `[0:v]crop=w='min(iw,ih*${w}/${h})':h='min(ih,iw*${h}/${w})':x='(iw-ow)*${b.across}':y='(ih-oh)/2',scale=${width}:${height},setsar=1[v]`,
        ],
        [opt("-map", "[v]"), opt("-map", "0:a?"), opt("-c:a", "copy")],
      );
    },
  }),
  recipe({
    id: "recipe-frame",
    title: "Save one frame as a picture",
    description: "Saves the picture at a chosen second of a video as an image.",
    primaryInput: "video_url",
    blanks: {
      video_url: url("The video"),
      second: number("How many seconds in", 0, 86400).default(1),
    },
    toRequest: ({ video_url, second }) =>
      request(
        [video_url],
        [`select='gte(t,${second})',showinfo`],
        [opt("-frames:v", 1), opt("-f", "image2")],
      ),
  }),
  recipe({
    id: "recipe-logo",
    title: "Add a logo",
    description:
      "Puts a logo on a video for its whole length: in a corner, or in the middle of the top or bottom edge. Top right unless you pick another place.",
    primaryInput: "video_url",
    brandInputs: { logo_url: "logo" },
    blanks: {
      video_url: url("The video"),
      logo_url: url("The logo image, ideally a PNG with a clear background"),
      logo_size: whole("Logo size in pixels, along its longest side", 8, 4000).default(150),
      corner: z.enum(LOGO_CORNERS).describe("Where the logo sits").default("top right"),
      margin: whole("Gap from the edges in pixels", 0, 4000).default(50),
    },
    toRequest: (b) => {
      const x = b.corner.endsWith("right")
        ? `main_w-overlay_w-${b.margin}`
        : b.corner.endsWith("middle")
          ? "(main_w-overlay_w)/2"
          : `${b.margin}`;
      const y = b.corner.startsWith("bottom") ? `main_h-overlay_h-${b.margin}` : `${b.margin}`;
      return request(
        [b.video_url, b.logo_url],
        [
          // Fits the logo in a square of that size and keeps its own shape, so a wide logo
          // is not squashed.
          `[1:v]scale=w=${b.logo_size}:h=${b.logo_size}:force_original_aspect_ratio=decrease[logo];[0:v][logo]overlay=x=${x}:y=${y}`,
        ],
        [opt("-f", "mp4"), opt("-c:v", "libx264"), opt("-preset", "veryfast")],
      );
    },
  }),
  recipe({
    id: "recipe-picture-on-picture",
    title: "Put a picture on a picture",
    description:
      "Centres one image over another, such as a screenshot of a post over a background. Makes an image.",
    primaryInput: "background_url",
    blanks: {
      background_url: url("The background image"),
      overlay_url: url("The image to put on top"),
      offset_down: whole("How far below the centre to place it, in pixels", -4000, 4000).default(
        200,
      ),
    },
    toRequest: (b) =>
      request(
        [b.background_url, b.overlay_url],
        [`[0:v][1:v]overlay=(main_w-overlay_w)/2:(main_h-overlay_h)/2+${b.offset_down}[outv]`],
        [opt("-map", "[outv]"), opt("-f", "image2")],
      ),
  }),
  recipe({
    id: "recipe-picture-on-video",
    title: "Put a picture on a video",
    description:
      "Centres an image over a video for its whole length, such as a screenshot of a post over footage.",
    primaryInput: "video_url",
    blanks: {
      video_url: url("The video"),
      overlay_url: url("The image to put on top"),
      offset_down: whole("How far below the centre to place it, in pixels", -4000, 4000).default(
        200,
      ),
    },
    toRequest: (b) =>
      request(
        [b.video_url, b.overlay_url],
        [`[0:v][1:v]overlay=(main_w-overlay_w)/2:(main_h-overlay_h)/2+${b.offset_down}[outv]`],
        [
          opt("-map", "[outv]"),
          opt("-map", "0:a"),
          opt("-c:v", "libx264"),
          opt("-preset", "veryfast"),
          opt("-c:a", "aac"),
          opt("-f", "mp4"),
        ],
      ),
  }),
  recipe({
    id: "recipe-reaction",
    title: "Reaction video",
    description:
      "Plays a second video in a bordered box over the main one and mixes both soundtracks. Both videos need sound.",
    primaryInput: "video_url",
    blanks: {
      video_url: url("The main video"),
      reaction_url: url("The video shown in the box"),
      box_scale: number("Size of the box, as a share of a 1080 by 1920 frame", 0.05, 1).default(
        0.45,
      ),
      box_x: whole("How far from the left the box sits", 0, 8000).default(500),
      box_y: whole("How far from the top the box sits", 0, 8000).default(950),
      show_until: number("Second at which the box disappears", 0, 86400).default(39),
      border_color: color.default("red"),
      border_width: whole("Border thickness in pixels", 0, 200).default(25),
    },
    toRequest: (b) =>
      request(
        [b.video_url, b.reaction_url],
        [
          `[1:v]scale=1080:1920[preScaledB];[preScaledB]scale=iw*${b.box_scale}:ih*${b.box_scale}[scaledB];[scaledB]drawbox=x=0:y=0:w=iw:h=ih:color=${b.border_color}@1:t=${b.border_width}[borderB];[0:v][borderB]overlay=x=${b.box_x}:y=${b.box_y}:enable='lte(t,${b.show_until})'[videoOut]`,
          "[0:a][1:a]amix=inputs=2:duration=longest[audioOut]",
        ],
        [
          opt("-map", "[videoOut]"),
          opt("-map", "[audioOut]"),
          opt("-c:v", "libx264"),
          opt("-preset", "veryfast"),
          opt("-c:a", "aac"),
          opt("-b:a", "192k"),
        ],
      ),
  }),
  recipe({
    id: "recipe-background-music",
    title: "Add background music",
    description:
      "Mixes a music track under a video's own sound without re-encoding the picture. The music dips while someone talks and comes back up in the pauses, or stays at one level if you pick that. The video needs sound.",
    primaryInput: "video_url",
    brandInputs: { music_url: "music" },
    blanks: {
      video_url: url("The video"),
      music_url: url("The music track"),
      video_volume: number("Loudness of the video's own sound (1 is unchanged)", 0, 10).default(1),
      music_volume: number(
        "Loudness of the music where nobody talks (1 is unchanged)",
        0,
        10,
      ).default(0.6),
      music_under_speech: z
        .enum(MUSIC_UNDER_SPEECH)
        .describe("Whether the music dips while someone talks")
        .default("dips while someone talks"),
    },
    toRequest: (b) =>
      request(
        [b.video_url, b.music_url],
        b.music_under_speech === "stays at one level"
          ? [
              `[0:a]volume=${b.video_volume}[audio1];[1:a]volume=${b.music_volume}[audio2];[audio1][audio2]amix=inputs=2:duration=longest[outa]`,
            ]
          : [
              `[0:a]aresample=48000,aformat=channel_layouts=stereo,volume=${b.video_volume}[voice]`,
              `[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=${b.music_volume}[music]`,
              ...duckedMix("voice", "music", "outa", "longest"),
            ],
        [opt("-map", "0:v"), opt("-map", "[outa]"), opt("-c:v", "copy"), opt("-c:a", "aac")],
      ),
  }),
  recipe({
    id: "recipe-text-on-picture",
    title: "Write on a picture",
    description: "Writes a line of text in the middle of an image. Makes an image.",
    primaryInput: "image_url",
    blanks: {
      image_url: url("The image"),
      text: text("The words to show"),
      font_size: whole("Text size in pixels", 8, 400).default(70),
      font_color: color.default("white"),
    },
    toRequest: (b) =>
      request(
        [b.image_url],
        [
          `drawtext=text=${drawtextValue(b.text)}:fontsize=${b.font_size}:fontcolor=${b.font_color}:${CENTRED}`,
        ],
        STILL,
      ),
  }),
  recipe({
    id: "recipe-certificate",
    title: "Fill in a certificate",
    description:
      "Writes a name, a course, an instructor and a date onto a certificate image. The positions suit a 2000 by 1414 template; change them to fit yours.",
    primaryInput: "image_url",
    blanks: {
      image_url: url("The blank certificate image"),
      name: text("Who it is for"),
      course: text("What it is for"),
      instructor: text("Who signed it"),
      date: text("The date to print"),
      font_color: color.default("black"),
      name_y: whole("How far from the top the name sits", 0, 20000).default(820),
      course_y: whole("How far from the top the course sits", 0, 20000).default(1000),
      footer_up: whole("How far from the bottom the instructor and date sit", 0, 20000).default(
        310,
      ),
    },
    toRequest: (b) =>
      request(
        [b.image_url],
        [
          `[0:v]drawtext=text=${drawtextValue(b.name)}:fontsize=55:fontcolor=${b.font_color}:x=(w-text_w)/2:y=${b.name_y}[v1]`,
          `[v1]drawtext=text=${drawtextValue(b.course)}:fontsize=30:fontcolor=${b.font_color}:x=(w-text_w)/2:y=${b.course_y}[v2]`,
          `[v2]drawtext=text=${drawtextValue(b.instructor)}:fontsize=25:fontcolor=${b.font_color}:x=410:y=h-${b.footer_up}[v3]`,
          `[v3]drawtext=text=${drawtextValue(b.date)}:fontsize=25:fontcolor=${b.font_color}:x=w-560:y=h-${b.footer_up}[outv]`,
        ],
        [opt("-map", "[outv]"), ...STILL],
      ),
  }),
  textRecipe({
    id: "recipe-text",
    title: "Write on a video",
    description: "Shows a line of text in the middle of a video for its whole length.",
    extra: {},
    filter: (b) => `[0:v]${drawtext(b, `:${CENTRED}`)}`,
  }),
  textRecipe({
    id: "recipe-text-scrolling",
    title: "Scrolling text",
    description: "Runs a line of text across the video from right to left, over and over.",
    extra: { speed: whole("Pixels moved each second", 1, 5000).default(100) },
    filter: (b) => `[0:v]${drawtext(b, `:x=w-mod(t*${b.speed}\\,w+text_w):y=(h-text_h)/2`)}`,
  }),
  textRecipe({
    id: "recipe-text-bouncing",
    title: "Bouncing text",
    description: "Shows text in the middle of the video, gently moving up and down.",
    extra: { bounce: whole("How far it moves, in pixels", 1, 2000).default(20) },
    filter: (b) => `[0:v]${drawtext(b, `:x=(w-text_w)/2:y=(h-text_h)/2+${b.bounce}*sin(2*t)`)}`,
  }),
  textRecipe({
    id: "recipe-text-shadow",
    title: "Text with a shadow",
    description: "Shows text with a drop shadow so it stands out from the picture.",
    extra: {
      shadow_color: color.default("black"),
      shadow_offset: whole("How far the shadow is pushed, in pixels", 0, 100).default(2),
    },
    filter: (b) =>
      `[0:v]${drawtext(b, `:shadowcolor=${b.shadow_color}:shadowx=${b.shadow_offset}:shadowy=${b.shadow_offset}:${CENTRED}`)}`,
  }),
  textRecipe({
    id: "recipe-text-outline",
    title: "Text with an outline",
    description: "Shows text with a coloured outline so it reads on any background.",
    extra: {
      outline_color: color.default("black"),
      outline_width: whole("Outline thickness in pixels", 0, 100).default(2),
    },
    filter: (b) =>
      `[0:v]${drawtext(b, `:borderw=${b.outline_width}:bordercolor=${b.outline_color}:${CENTRED}`)}`,
  }),
  textRecipe({
    id: "recipe-text-box",
    title: "Text on a box",
    description: "Shows text on a see-through box, like a lower-third title.",
    extra: {
      box_color: color.default("black"),
      box_opacity: number("How solid the box is, from 0 to 1", 0, 1).default(0.5),
    },
    filter: (b) =>
      `[0:v]${drawtext(b, `:box=1:boxcolor=${b.box_color}@${b.box_opacity}:${CENTRED}`)}`,
  }),
  textRecipe({
    id: "recipe-text-fade-in",
    title: "Text that fades in",
    description: "Fades text in at the start of the video and keeps it there.",
    extra: { fade_seconds: number("How long the fade takes", 0.1, 60).default(1) },
    filter: (b) =>
      `[0:v]${drawtext(b, `:alpha='if(lt(t,${b.fade_seconds}),t/${b.fade_seconds},1)':${CENTRED}`)}`,
  }),
  textRecipe({
    id: "recipe-text-see-through",
    title: "See-through text",
    description: "Shows partly see-through text, useful as a watermark.",
    extra: { opacity: number("How solid the text is, from 0 to 1", 0, 1).default(0.5) },
    filter: (b) =>
      `[0:v]${drawtext({ ...b, font_color: `${b.font_color}@${b.opacity}` }, `:${CENTRED}`)}`,
  }),
  textRecipe({
    id: "recipe-text-timestamp",
    title: "Running clock with text",
    description: "Shows the time elapsed in the video, followed by your text.",
    extra: {},
    filter: (b) =>
      // The clock is FFmpeg's own expansion; only the person's words are escaped.
      `[0:v]${drawtext(b, `:${CENTRED}`, `'%{pts\\:hms} '${drawtextValue(b.text)}`)}`,
  }),
  textRecipe({
    id: "recipe-text-rotated",
    title: "Tilted video with text",
    description: "Writes text on the video, then tilts the whole picture by an angle.",
    extra: { angle: number("Degrees to tilt, clockwise", -360, 360).default(45) },
    filter: (b) => {
      const radians = `${b.angle}*(PI/180)`;
      return `[0:v]${drawtext(b, `:${CENTRED}:alpha=1`)}[text]; [text]rotate=${radians}:ow=rotw(${radians}):oh=roth(${radians})[rotated_text]; [0:v][rotated_text]overlay=(W-w)/2:(H-h)/2`;
    },
  }),
  textRecipe({
    id: "recipe-text-mirrored",
    title: "Mirrored video with text",
    description: "Writes text on the video, then flips the whole picture left to right.",
    extra: {},
    filter: (b) =>
      `[0:v]${drawtext(b, `:${CENTRED}`)}[text]; [text]hflip[mirrored_text]; [0:v][mirrored_text]overlay=(W-w)/2:(H-h)/2`,
  }),
];
