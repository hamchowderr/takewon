import { type FileFacts, type SpokenWord, getStep, type MediaFacts } from "../src";

type Option = { option: string; argument?: string | number };
export type ComposeRequest = {
  inputs: { file_url: string; options?: Option[] }[];
  filters: { filter: string }[];
  outputs: { options: Option[] }[];
};

export const BASE = "https://files.example.com/";
export const at = (file: string) => `${BASE}${file}`;

// The samples made in variants-ffmpeg.test.ts. base.mp4 is a 12 s vertical "ad" whose sound goes quiet
// from 2.8 to 3.4 s (after the hook) and from 8.6 to 9.2 s (before the call to action).
export const BASE_PAUSES = [
  { start: 2.8, end: 3.4 },
  { start: 8.6, end: 9.2 },
];
export const FACTS: Record<string, MediaFacts> = {
  "base.mp4": {
    duration: 12,
    width: 1080,
    height: 1920,
    fps: 30,
    hasAudio: true,
    hasVideo: true,
    pauses: BASE_PAUSES,
  },
  "hook2.mp4": { duration: 2.5, width: 720, height: 1280, fps: 30, hasAudio: true, hasVideo: true },
  "hook3.mp4": { duration: 3, width: 1280, height: 720, fps: 25, hasAudio: false, hasVideo: true },
  "cta2.mp4": { duration: 2, width: 1080, height: 1920, fps: 30, hasAudio: true, hasVideo: true },
  "song.mp3": { duration: 40, hasAudio: true, hasVideo: false },
};

export const SAMPLE: Record<string, Record<string, unknown>> = {
  "recipe-hook-variants": {
    video_url: at("base.mp4"),
    hook_2_url: at("hook2.mp4"),
    hook_3_url: at("hook3.mp4"),
    ending_2_url: at("cta2.mp4"),
    ending_seconds: 3,
  },
  "recipe-length-cuts": { video_url: at("base.mp4"), lengths: "6, 10, 30" },
  "recipe-opening-lines": {
    video_url: at("base.mp4"),
    line_1: "Stop scrolling: this changed my mornings",
    line_2: "I wish I knew this at 20",
  },
  "recipe-song-teasers": { media_url: at("song.mp3"), length: 8 },
  "recipe-variant-music": { video_url: at("base.mp4"), music_url: at("loop.mp3") },
};

export function factsFor(id: string, input: Record<string, unknown>): FileFacts {
  const facts: FileFacts = {};
  for (const field of getStep(id)!.readsFirst ?? []) {
    const value = input[field];
    if (typeof value === "string") facts[field] = FACTS[value.slice(BASE.length)];
  }
  return facts;
}

export function build(id: string, extra: Record<string, unknown> = {}) {
  const step = getStep(id)!;
  const input = step.input.parse({ ...SAMPLE[id], ...extra }) as Record<string, unknown>;
  return {
    request: step.toRequest!(input, factsFor(id, input)) as ComposeRequest,
    labels: step.outputLabels!(input, 0),
  };
}

/** Words of `sentence` spread evenly from `from` to `to` seconds, as a transcript has them. */
export function said(sentence: string, from: number, to: number): SpokenWord[] {
  const parts = sentence.split(" ");
  const step = (to - from) / parts.length;
  return parts.map((text, index) => ({
    text,
    start: Math.round((from + index * step) * 1000) / 1000,
    end: Math.round((from + (index + 1) * step - 0.05) * 1000) / 1000,
  }));
}

// What the creator says in base.mp4: the hook, the middle, the disclosure, the call to action.
export const BASE_WORDS = [
  ...said("Stop scrolling right now.", 0.2, 2.7),
  ...said("I tried this serum for thirty days and my skin has never looked this good.", 3.5, 8.5),
  ...said("This is a paid partnership with Boots.", 9.3, 10.9),
  ...said("Link below.", 11, 11.8),
];
