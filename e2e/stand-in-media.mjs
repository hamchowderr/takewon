// What the browser tests' stand-in file server and toolkit serve: its ports, what the
// stand-in transcribe heard, the clips and stills, and the bucket's folders and uploads.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const FILES_PORT = 8766;
export const TOOLKIT_PORT = 8767;
export const FILES = `http://127.0.0.1:${FILES_PORT}`;
export const CLIPS = ["opening-hello", "why-the-station-matters"];
/** What the stand-in transcribe says was said in any file. */
/** What every caption file in the stand-in bucket says, as SRT. */
export const CAPTIONS =
  "1\n00:00:01,000 --> 00:00:02,500\nWelcome back to the station.\n\n2\n00:00:03,000 --> 00:00:05,000\nToday we talk about pricing your edits.\n";

/** Each word with its timing, as Whisper gives them with word timestamps. */
const timedWords = (text, start, step) =>
  text
    .trim()
    .split(" ")
    .map((word, index) => ({
      word: ` ${word}`,
      start: start + index * step,
      end: start + index * step + step * 0.8,
    }));

export const SEGMENTS = [
  {
    id: 0,
    start: 0,
    end: 2.5,
    text: " Welcome back to the station.",
    tokens: [1],
    words: timedWords("Welcome back to the station.", 0, 0.5),
  },
  {
    id: 1,
    start: 2.5,
    end: 6,
    text: " Today we talk about pricing your edits.",
    tokens: [2],
    words: timedWords("Today we talk about pricing your edits.", 2.5, 0.5),
  },
];

/**
 * What was said in a file with "talk" in its name: a 40-second talk about pricing, with
 * stronger and weaker moments, for picking the best of them.
 */
const TALK_LINES = [
  [0, "Welcome back to the station, everyone."],
  [3, "Today we talk about pricing your edits."],
  [6.5, "Never quote a price on the first call."],
  [10, "Ask what the video has to do for them first, then price the result, not the hours."],
  [17, "Most creators charge far too little for their work."],
  [21, "I doubled my rate last spring and lost one client out of twelve."],
  [27, "Anyway, that is about it for the intro."],
  [31, "So send me your questions and we will get to them next week."],
];
export const TALK_SEGMENTS = TALK_LINES.map(([start, text], id) => {
  const words = text.split(" ").length;
  const next = TALK_LINES[id + 1]?.[0] ?? start + words * 0.4 + 0.5;
  const step = Math.min(0.4, (next - start - 0.4) / words);
  return {
    id,
    start,
    end: start + words * step,
    text: ` ${text}`,
    tokens: [id + 1],
    words: timedWords(text, start, step),
  };
});

const clip = fileURLToPath(new URL("./fixtures/clip.webm", import.meta.url));
// For a screen recording on real footage: STAND_IN_CLIP is served instead of the short
// clip, and STAND_IN_PLAIN for any name with "plain" in it. Their details and camera cuts
// are then read from the files themselves.
export const ownClip = process.env.STAND_IN_CLIP ?? null;
const plainClip = process.env.STAND_IN_PLAIN ?? null;
// The short clip has no sound; a name with "voiced" in it gets one that does, as a take
// of someone talking would.
const voiced = join(mkdtempSync(join(tmpdir(), "takewon-e2e-voiced-")), "voiced.webm");
execFileSync(
  "ffmpeg",
  [
    "-y",
    ...["-f", "lavfi", "-i", "testsrc=size=320x180:rate=25:duration=6"],
    ...["-f", "lavfi", "-i", "sine=frequency=220:duration=6"],
    ...["-c:v", "libvpx", "-b:v", "300k", "-c:a", "libopus", "-shortest", voiced],
  ],
  { stdio: "ignore" },
);
// A file with "talk" in its name is 40 seconds long, as long as what TALK_SEGMENTS says.
const talk = join(mkdtempSync(join(tmpdir(), "takewon-e2e-talk-")), "talk.webm");
execFileSync(
  "ffmpeg",
  [
    "-y",
    ...["-f", "lavfi", "-i", "testsrc=size=180x320:rate=15:duration=40"],
    ...["-f", "lavfi", "-i", "sine=frequency=220:duration=40"],
    ...["-c:v", "libvpx", "-b:v", "150k", "-c:a", "libopus", "-shortest", talk],
  ],
  { stdio: "ignore" },
);
export const clipFor = (url) =>
  /talk/.test(url)
    ? talk
    : /voiced/.test(url)
      ? voiced
      : plainClip && /plain/.test(url)
        ? plainClip
        : (ownClip ?? clip);
export const still = fileURLToPath(new URL("./fixtures/still.jpg", import.meta.url));
// Thumbnails the Make Thumbnails step "made": real renders of the toolkit's layouts, one
// for each version, served for any file whose name says which thumbnail it is.
export const thumbnailOf = (url) => {
  const version = /thumbnail.*?v([1-3])(?![0-9])/i.exec(decodeURIComponent(url))?.[1];
  return version
    ? fileURLToPath(new URL(`./fixtures/thumbnails/youtube-v${version}.jpg`, import.meta.url))
    : null;
};
// Files the real jobs make, served at /stand-in/made/<name>: inside the bucket, as the
// toolkit puts them, so they can be kept in Finished/ like any other.
export const made = mkdtempSync(join(tmpdir(), "takewon-e2e-made-"));
// The bucket's folders, so a folder can be picked and made. Files are not kept.
export const folders = new Set(["podcast/", "podcast/raw/"]);
// Files copied inside the bucket, such as finished files kept in Finished/<automation>/,
// by their whole key, so a list shows them where they were put.
export const copied = new Map();

// Parts sent to the bucket for uploads in parts: upload id -> { key, parts: part -> bytes }.
export const partUploads = new Map();
// Uploads in parts that were put together: key -> { parts, bytes }.
export const joined = new Map();

export const TYPES = { png: "image/png", jpg: "image/jpeg", mp3: "audio/mpeg", mp4: "video/mp4" };
