import { BEAT_CUT_STEP, type Beats, type FileFacts, getStep } from "../src";

type Option = { option: string; argument?: string | number };
export type ComposeRequest = {
  inputs: { file_url: string; options?: Option[] }[];
  filters: { filter: string }[];
  outputs: { options: Option[] }[];
};

export const BASE = "https://files.example.com/";
export const at = (file: string) => `${BASE}${file}`;

/** A song at 120 beats a minute: a beat every half second from 0.25 s, a bar every 2 s. */
export function song(length = 20, start = 0.25, beat = 0.5): Beats {
  const beats: number[] = [];
  for (let time = start; time < length - 0.1; time += beat)
    beats.push(Math.round(time * 1000) / 1000);
  return {
    tempo: 60 / beat,
    steadiness: 0.9,
    beats,
    downbeats: beats.filter((_, i) => i % 4 === 0),
  };
}

export const SONG: FileFacts = { music_url: { duration: 20, hasAudio: true, beats: song() } };

export function build(extra: Record<string, unknown> = {}, facts: FileFacts = SONG) {
  const step = getStep(BEAT_CUT_STEP)!;
  const input = step.input.parse({
    video_urls: [
      { video_url: at("red.mp4") },
      { video_url: at("green.mp4") },
      { video_url: at("blue.png") },
    ],
    music_url: at("song.wav"),
    ...extra,
  });
  return step.toRequest!(input, facts) as ComposeRequest;
}
