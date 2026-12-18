import { z } from "zod";
import type { MediaFacts, StepDefinition } from "./define";
import { StepSetupError } from "./define";
import { composeParts } from "./editing-parts";

/**
 * Make A Spotify Canvas: the short vertical loop Spotify plays in Now Playing instead of
 * the cover art. Spotify's rules (support.spotify.com, "Canvas guidelines"): 3 to 8
 * seconds, 9:16, between 720 and 1080 pixels tall, MP4 or JPG; an upload even slightly off
 * fails. So the file is always 608x1080 with no sound (Spotify plays the song under it).
 *
 * From a video: one stretch, cropped to fill the frame, looped the way Spotify names it
 * (Continuous, Rebound or Hard cut). Left to choose, it takes the middle of the longest
 * stretch with no camera cut, because Spotify advises against rapid cuts.
 * From a picture (cover art): the art kept whole over a blurred copy of itself, slowly
 * zooming in and back out, so the last frame meets the first. One compose request, no AI.
 */

const { opt, url, number, choice, rateOf, seconds, editStep } = composeParts;

export const SPOTIFY_CANVAS_STEP = "recipe-spotify-canvas";
export const CANVAS_LOOPS = ["continuous", "rebound", "hard cut"] as const;
export type CanvasLoop = (typeof CANVAS_LOOPS)[number];

/** 9:16 at Spotify's tallest allowed height, rounded to an even width for H.264. */
export const CANVAS_WIDTH = 608;
export const CANVAS_HEIGHT = 1080;
/** Spotify's shortest and longest Canvas, in seconds. */
export const CANVAS_SHORTEST = 3;
export const CANVAS_LONGEST = 8;
/** How much bigger a picture gets at the middle of its zoom. */
const PICTURE_ZOOM = 0.08;
/** A file shorter than this is read as a picture, not a video. */
const PICTURE_LENGTH = 0.5;

const SIZE = `${CANVAS_WIDTH}:${CANVAS_HEIGHT}`;
const CANVAS_OUT = [
  opt("-an"),
  opt("-c:v", "libx264"),
  opt("-preset", "veryfast"),
  opt("-crf", 20),
  opt("-pix_fmt", "yuv420p"),
  opt("-movflags", "+faststart"),
  opt("-f", "mp4"),
];

/**
 * Stops the file on a whole frame at or under the length, at a steady frame rate. Spotify
 * refuses a file even slightly over 8 seconds, and FFmpeg's own -t can run a frame past.
 */
const lengthOut = (length: number, rate: number) => [
  opt("-r", rate),
  opt("-frames:v", Math.floor(length * rate + 1e-6)),
];

/** "1:05", "65" or "1:02:03" as seconds; undefined when it is not a time. */
export function timeOf(typed: string): number | undefined {
  const pieces = typed.trim().split(":").map(Number);
  if (pieces.length > 3 || pieces.some((piece) => !Number.isFinite(piece) || piece < 0)) {
    return undefined;
  }
  return pieces.reduce((sum, piece) => sum * 60 + piece, 0);
}

/** How many seconds of the video one loop uses: a rebound plays half of it twice. */
export function stretchNeeded(loop: CanvasLoop, length: number): number {
  if (loop === "rebound") return length / 2;
  if (loop === "continuous") return length + blendOf(length);
  return length;
}

/** How long a continuous loop's end blends into its start. */
const blendOf = (length: number) => Math.min(1, length / 4);

/**
 * Where the loop starts when none is given: the middle of the longest stretch between
 * camera cuts, so the Canvas has no cut of its own. With no cuts read, the middle of the
 * video. Always leaves room for `needed` seconds.
 */
const LONG_VIDEO = 60;

export function quietestStart(cuts: number[], length: number, needed: number): number {
  // In a long video the opening titles and end credits are often its longest uncut
  // shots, so only the part between the first tenth and the last 15% is searched.
  const long = length >= LONG_VIDEO;
  const first = long ? length * 0.1 : 0;
  const last = long ? length * 0.85 : length;
  const marks = [
    first,
    ...cuts.filter((at) => at > first && at < last).sort((a, b) => a - b),
    last,
  ];
  let from = first;
  let to = last;
  if (cuts.length > 0) {
    let longest = -1;
    for (let index = 1; index < marks.length; index += 1) {
      const span = marks[index] - marks[index - 1];
      if (span > longest) {
        longest = span;
        from = marks[index - 1];
        to = marks[index];
      }
    }
  }
  const start = to - from >= needed ? from + (to - from - needed) / 2 : from;
  return Math.max(0, Math.min(start, length - needed));
}

function pictureRequest(image: string, length: number) {
  // Drawn at twice the size so the slow zoom moves in half pixels, then scaled down.
  const big = `${CANVAS_WIDTH * 2}:${CANVAS_HEIGHT * 2}`;
  const zoom = `(1+${PICTURE_ZOOM}*(1-cos(2*PI*t/${seconds(length)}))/2)`;
  const filter = [
    `[0:v]split=2[back][front]`,
    `[back]scale=${big}:force_original_aspect_ratio=increase,crop=${big},boxblur=40:2[blurred]`,
    `[front]scale=${big}:force_original_aspect_ratio=decrease[fitted]`,
    `[blurred][fitted]overlay=(W-w)/2:(H-h)/2,setsar=1,` +
      `scale=w='trunc(${CANVAS_WIDTH * 2}*${zoom}/2)*2':h='trunc(${CANVAS_HEIGHT * 2}*${zoom}/2)*2':eval=frame,` +
      `crop=${big},scale=${SIZE},setsar=1,format=yuv420p[v]`,
  ].join(";");
  return {
    inputs: [
      {
        file_url: image,
        options: [opt("-framerate", 30), opt("-loop", 1), opt("-t", seconds(length))],
      },
    ],
    filters: [{ filter }],
    outputs: [{ options: [opt("-map", "[v]"), ...lengthOut(length, 30), ...CANVAS_OUT] }],
  };
}

function videoRequest(
  video: string,
  facts: MediaFacts & { duration: number },
  loop: CanvasLoop,
  wanted: number,
  typedStart: string,
) {
  if (facts.duration < CANVAS_SHORTEST) {
    throw new StepSetupError(
      `The video is ${seconds(facts.duration)} seconds long; a Canvas needs at least ${CANVAS_SHORTEST}.`,
    );
  }
  const length = Math.min(wanted, facts.duration);
  // A short video gets a shorter loop rather than running past its end.
  let needed = stretchNeeded(loop, length);
  const fitted = needed > facts.duration ? (length * facts.duration) / needed : length;
  needed = stretchNeeded(loop, fitted);
  const given = typedStart.trim() ? timeOf(typedStart) : undefined;
  if (typedStart.trim() && given === undefined) {
    throw new StepSetupError(`"${typedStart}" is not a time. Write it like 1:05.`);
  }
  const start =
    given === undefined
      ? quietestStart(facts.cuts ?? [], facts.duration, needed)
      : Math.max(0, Math.min(given, facts.duration - needed));
  // A whole number of frames a second, so the file can stop on Spotify's limit exactly.
  const rate = Math.round(rateOf(facts));
  const piece = `[0:v]trim=start=${seconds(start)}:end=${seconds(start + needed)},setpts=PTS-STARTPTS,fps=${rate},scale=${SIZE}:force_original_aspect_ratio=increase,crop=${SIZE},setsar=1,format=yuv420p`;
  let filter: string;
  if (loop === "continuous") {
    // The stretch runs a little long; its extra end fades into its own start, so the
    // last frame leads straight back to the first. xfade needs a frame rate it is told
    // after each trim (FFmpeg 7 drops it).
    const blend = seconds(blendOf(fitted));
    filter = `${piece},split=2[body][head];[body]trim=start=${blend},setpts=PTS-STARTPTS,fps=${rate}[main];[head]trim=end=${blend},setpts=PTS-STARTPTS,fps=${rate}[tail];[main][tail]xfade=transition=fade:duration=${blend}:offset=${seconds(fitted - blendOf(fitted))}[v]`;
  } else if (loop === "rebound") {
    // Forwards, then backwards without repeating the turning frames, so it never stalls.
    const frames = Math.max(3, Math.round(needed * rate));
    filter = `${piece},trim=end_frame=${frames},split=2[ahead][back];[back]reverse,trim=start_frame=1:end_frame=${frames - 1},setpts=PTS-STARTPTS[behind];[ahead][behind]concat=n=2:v=1:a=0[v]`;
  } else {
    filter = `${piece}[v]`;
  }
  return {
    inputs: [{ file_url: video }],
    filters: [{ filter }],
    outputs: [{ options: [opt("-map", "[v]"), ...lengthOut(fitted, rate), ...CANVAS_OUT] }],
  };
}

export const spotifyCanvasStep: StepDefinition = editStep({
  id: SPOTIFY_CANVAS_STEP,
  title: "Make A Spotify Canvas",
  description:
    "Makes the short vertical loop Spotify plays behind a song in Now Playing, sized to Spotify's rules (3 to 8 seconds, 9:16, 1080 pixels tall, MP4, no sound). From a music video or footage it takes one stretch with no camera cut, unless you say where, and loops it smoothly. From cover art it slowly zooms in and back out. Upload the file in Spotify for Artists under Music, then Add Canvas. No AI.",
  primaryInput: "media_url",
  readsFirst: ["media_url"],
  readsCuts: ["media_url"],
  blanks: {
    media_url: url("The music video, footage or cover art"),
    length: number("How long the loop is, in seconds", CANVAS_SHORTEST, CANVAS_LONGEST)
      .default(CANVAS_LONGEST)
      .meta({ title: "Length" }),
    loop: choice(
      CANVAS_LOOPS,
      "How it loops: continuous blends the end into the start, rebound plays forwards then backwards, hard cut jumps back to the start",
    )
      .default("continuous")
      .meta({ title: "Loop" }),
    start: z
      .string()
      .max(12)
      .regex(/^[0-9:.\s]*$/)
      .default("")
      .describe(
        "Where in the video the loop starts, such as 1:05. Leave empty to pick a stretch with no camera cut",
      )
      .meta({ title: "Starts at" }),
  },
  toRequest: (b, facts) => {
    const media = facts.media_url;
    if (!media)
      throw new StepSetupError("The file could not be read, so no Canvas can be made from it.");
    if (media.hasVideo === false) {
      throw new StepSetupError("A Canvas needs a video or a picture; this file only has sound.");
    }
    if (!media.duration || media.duration < PICTURE_LENGTH) {
      return pictureRequest(b.media_url, b.length);
    }
    return videoRequest(
      b.media_url,
      { ...media, duration: media.duration },
      b.loop,
      b.length,
      b.start,
    );
  },
});
