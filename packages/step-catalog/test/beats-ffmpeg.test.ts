import { execFile, execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BEAT_CUT_STEP, getStep, SPLIT_SHOTS_STEP } from "../src";
import { type ComposeRequest, BASE, at, SONG } from "./beats-helpers";

const runFile = promisify(execFile);
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

/** Cut To The Beat on a real FFmpeg, built the way the toolkit's compose route builds it. */
describe.skipIf(!hasFfmpeg)("Cut To The Beat on a real FFmpeg", () => {
  let dir = "";
  const ffmpeg = (args: string[]) =>
    runFile("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { timeout: 180_000 });

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "beats-"));
    // Clips of one colour each, shorter than they are needed, so they must loop.
    for (const [name, colour] of [
      ["red.mp4", "red"],
      ["green.mp4", "green"],
    ]) {
      await ffmpeg([
        ...["-f", "lavfi", "-i", `color=${colour}:size=640x360:rate=25:duration=1.5`],
        ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"],
        path.join(dir, name),
      ]);
    }
    await ffmpeg([
      ...["-f", "lavfi", "-i", "color=blue:size=400x400", "-frames:v", "1"],
      path.join(dir, "blue.png"),
    ]);
    // A kick every half second from 0.25 s.
    await ffmpeg([
      ...[
        "-f",
        "lavfi",
        "-i",
        "aevalsrc='0.8*sin(2*PI*60*t)*exp(-30*mod(t+0.25,0.5))':s=44100:d=20",
      ],
      path.join(dir, "song.wav"),
    ]);
  }, 120_000);

  afterAll(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  async function run(request: ComposeRequest): Promise<string> {
    const args: string[] = [];
    for (const input of request.inputs) {
      for (const item of input.options ?? []) {
        args.push(item.option);
        if (item.argument !== undefined) args.push(String(item.argument));
      }
      args.push("-i", path.join(dir, input.file_url.slice(BASE.length)));
    }
    args.push("-filter_complex", request.filters.map((item) => item.filter).join(";"));
    for (const item of request.outputs[0].options) {
      args.push(item.option);
      if (item.argument !== undefined) args.push(String(item.argument));
    }
    const file = path.join(dir, "beat-cut.mp4");
    args.push(file);
    await ffmpeg(args);
    return file;
  }

  /** The colour of the frame at each half second, by its average red, green and blue. */
  function colourAt(file: string, time: number): string {
    const raw = execFileSync("ffmpeg", [
      ...["-v", "error", "-ss", String(time), "-i", file, "-frames:v", "1"],
      ...["-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
    ]);
    const [r, g, b] = [...raw];
    return r > 150 && g < 100
      ? "red"
      : g > 100 && r < 100 && b < 100
        ? "green"
        : b > 150
          ? "blue"
          : "?";
  }

  it("changes the picture on every second beat, clips in turn and the picture held", async () => {
    const step = getStep(BEAT_CUT_STEP)!;
    const input = step.input.parse({
      video_urls: [
        { video_url: at("red.mp4") },
        { video_url: at("green.mp4") },
        { video_url: at("blue.png") },
      ],
      music_url: at("song.wav"),
      length: 8,
      shape: "square",
    });
    const file = await run(step.toRequest!(input, SONG) as ComposeRequest);
    const facts = execFileSync("ffprobe", [
      ...["-v", "error", "-show_entries", "stream=codec_type,width,height,duration"],
      ...["-of", "json", file],
    ]).toString();
    const streams = JSON.parse(facts).streams as Record<string, string | number>[];
    const video = streams.find((s) => s.codec_type === "video")!;
    expect([video.width, video.height]).toEqual([1080, 1080]);
    expect(Number(video.duration)).toBeCloseTo(8, 1);
    expect(Number(streams.find((s) => s.codec_type === "audio")!.duration)).toBeCloseTo(8, 1);
    // A second per piece: red, green, blue, then red again from where it left off (looped).
    const seen = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5].map((time) => colourAt(file, time));
    expect(seen).toEqual(["red", "green", "blue", "red", "green", "blue", "red", "green"]);
    // The cuts are on the beat: just before and after each whole second the colour changes.
    for (const cut of [1, 2, 3]) {
      expect(colourAt(file, cut - 0.05)).not.toBe(colourAt(file, cut + 0.05));
    }
  }, 120_000);

  it("splits a video into its shots on the exact frame of each camera cut", async () => {
    // Red for 2 s, green for 3 s, blue for 2 s: cuts at 2 and 5.
    const shots = path.join(dir, "shots.mp4");
    await ffmpeg([
      ...["-f", "lavfi", "-i", "color=red:size=320x240:rate=30:duration=2"],
      ...["-f", "lavfi", "-i", "color=green:size=320x240:rate=30:duration=3"],
      ...["-f", "lavfi", "-i", "color=blue:size=320x240:rate=30:duration=2"],
      ...["-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]", "-map", "[v]"],
      ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"],
      shots,
    ]);
    const step = getStep(SPLIT_SHOTS_STEP)!;
    const request = step.toRequest!(step.input.parse({ video_url: at("shots.mp4") }), {
      video_url: { duration: 7, hasVideo: true, cuts: [2, 5] },
    }) as ComposeRequest;
    const args = ["-i", shots];
    const files = request.outputs.map((output, index) => {
      for (const item of output.options) {
        args.push(item.option);
        if (item.argument !== undefined) args.push(String(item.argument));
      }
      const file = path.join(dir, `shot${index}.mp4`);
      args.push(file);
      return file;
    });
    await ffmpeg(args);
    const length = (file: string) =>
      Number(
        execFileSync("ffprobe", [
          ...["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file],
        ]).toString(),
      );
    expect(files.map(length).map((n) => Math.round(n * 10) / 10)).toEqual([2, 3, 2]);
    // Each shot is one colour from its first frame to its last.
    expect(files.map((file) => [colourAt(file, 0), colourAt(file, length(file) - 0.05)])).toEqual([
      ["red", "red"],
      ["green", "green"],
      ["blue", "blue"],
    ]);
  }, 120_000);
});
