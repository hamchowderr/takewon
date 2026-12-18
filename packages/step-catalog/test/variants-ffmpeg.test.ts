import { execFile, execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { KEEP_DISCLOSURE, getStep, VARIANT_MUSIC_STEP, BODY_ONLY } from "../src";
import { type ComposeRequest, BASE, at, FACTS, build, BASE_WORDS } from "./variants-helpers";

const runFile = promisify(execFile);
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

/** Each variant step on a real FFmpeg, built the way the toolkit's compose route builds it. */
describe.skipIf(!hasFfmpeg)("variant steps on a real FFmpeg", () => {
  let dir = "";
  const ffmpeg = (args: string[]) =>
    runFile("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { timeout: 180_000 });
  const probe = (file: string, entries: string, stream = "v:0") =>
    execFileSync("ffprobe", [
      ...["-v", "error", "-select_streams", stream],
      ...["-show_entries", entries, "-of", "csv=p=0:s=x", file],
    ])
      .toString()
      .trim();
  const length = (file: string) =>
    Number(
      execFileSync("ffprobe", [
        ...["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file],
      ]).toString(),
    );

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "variants-"));
    // A tone that goes quiet in the two pauses, as speech would.
    await ffmpeg([
      ...["-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=30:duration=12"],
      ...["-f", "lavfi", "-i", "sine=frequency=300:duration=12"],
      ...["-af", "volume=enable='between(t,2.8,3.4)+between(t,8.6,9.2)':volume=0"],
      ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac"],
      path.join(dir, "base.mp4"),
    ]);
    const clip = (name: string, size: string, rate: number, seconds: number, sound: boolean) =>
      ffmpeg([
        ...["-f", "lavfi", "-i", `testsrc=size=${size}:rate=${rate}:duration=${seconds}`],
        ...(sound ? ["-f", "lavfi", "-i", `sine=frequency=500:duration=${seconds}`] : []),
        ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"],
        ...(sound ? ["-c:a", "aac"] : ["-an"]),
        path.join(dir, name),
      ]);
    await clip("hook2.mp4", "720x1280", 30, 2.5, true);
    await clip("hook3.mp4", "1280x720", 25, 3, false);
    await clip("cta2.mp4", "1080x1920", 30, 2, true);
    await ffmpeg([
      ...["-f", "lavfi", "-i", "sine=frequency=220:duration=40"],
      path.join(dir, "song.mp3"),
    ]);
    // A short music track, shorter than the video, so it has to loop.
    await ffmpeg([
      ...["-f", "lavfi", "-i", "sine=frequency=880:duration=4"],
      path.join(dir, "loop.mp3"),
    ]);
  }, 120_000);

  afterAll(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  async function run(request: ComposeRequest, name: string): Promise<string[]> {
    const args: string[] = [];
    for (const input of request.inputs) {
      for (const item of input.options ?? []) {
        args.push(item.option);
        if (item.argument !== undefined) args.push(String(item.argument));
      }
      args.push("-i", path.join(dir, input.file_url.slice(BASE.length)));
    }
    if (request.filters.length > 0) {
      args.push("-filter_complex", request.filters.map((item) => item.filter).join(";"));
    }
    const outputs = request.outputs.map((output, index) => {
      for (const item of output.options) {
        args.push(item.option);
        if (item.argument !== undefined) args.push(String(item.argument));
      }
      const format = String(output.options.find((item) => item.option === "-f")?.argument);
      const file = path.join(dir, `${name}-${index}.${format === "mp3" ? "mp3" : "mp4"}`);
      args.push(file);
      return file;
    });
    await ffmpeg(args);
    return outputs;
  }

  it("keeps the paid-ad disclosure in a 6 second cut, picture and sound together", async () => {
    const step = getStep("recipe-length-cuts")!;
    const input = step.input.parse({
      video_url: at("base.mp4"),
      lengths: "6",
      disclosure: KEEP_DISCLOSURE,
    }) as Record<string, unknown>;
    const request = step.toRequest!(input, {
      video_url: { ...FACTS["base.mp4"], words: BASE_WORDS },
    }) as ComposeRequest;
    const [file] = await run(request, "disclosure");
    // The start to the first pause (3.05 s) and the disclosure (9.15 to 11 s).
    expect(length(file)).toBeCloseTo(3.05 + 1.85, 0);
    expect(length(file)).toBeLessThanOrEqual(6);
    expect(
      Number(
        execFileSync("ffprobe", [
          ...["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=duration"],
          ...["-of", "csv=p=0", file],
        ]).toString(),
      ),
    ).toBeCloseTo(4.9, 0);
  }, 180_000);

  it("makes every hook and ending pairing at the base cut's size", async () => {
    const files = await run(build("recipe-hook-variants").request, "variants");
    expect(files).toHaveLength(6);
    // Base hook (0 to 3 s) + middle (3 to 9 s) + base ending (9 to 12 s) is the base.
    expect(length(files[0])).toBeCloseTo(12, 0);
    // The 2.5 s hook in place of the 3 s one, then the 2 s ending in place of 3 s.
    expect(length(files[3])).toBeCloseTo(2.5 + 6 + 2, 0);
    // The silent, wide hook is fitted into the vertical frame, and has quiet under it.
    expect(length(files[4])).toBeCloseTo(3 + 6 + 3, 0);
    for (const file of files) {
      expect(probe(file, "stream=width,height")).toBe("1080x1920");
      expect(probe(file, "stream=codec_type", "a")).toBe("audio");
    }
  }, 180_000);

  it("puts each hook take in front of the whole body, then each ending", async () => {
    const files = await run(
      build("recipe-hook-variants", {
        base_cut: BODY_ONLY,
        hook_1_url: at("hook2.mp4"),
        hook_2_url: at("hook3.mp4"),
        hook_3_url: undefined,
        ending_1_url: at("cta2.mp4"),
        ending_2_url: undefined,
      }).request,
      "body-only",
    );
    expect(files).toHaveLength(2);
    // 2.5 s hook + the whole 12 s body + 2 s ending; then the 3 s silent, wide hook.
    expect(length(files[0])).toBeCloseTo(2.5 + 12 + 2, 0);
    expect(length(files[1])).toBeCloseTo(3 + 12 + 2, 0);
    for (const file of files) expect(probe(file, "stream=width,height")).toBe("1080x1920");
  }, 180_000);

  it("cuts each length, never longer than asked", async () => {
    const files = await run(build("recipe-length-cuts").request, "lengths");
    expect(files).toHaveLength(3);
    expect(length(files[0])).toBeLessThanOrEqual(6.1);
    // 10 s ends in the pause at 8.6 s rather than mid-word.
    expect(length(files[1])).toBeCloseTo(8.85, 0);
    // 30 s: the 12 s video is kept whole.
    expect(length(files[2])).toBeCloseTo(12, 0);
    const [withEnding] = await run(
      build("recipe-length-cuts", { lengths: "6", ending_seconds: 3 }).request,
      "lengths-ending",
    );
    expect(length(withEnding)).toBeCloseTo(6, 0);
  }, 180_000);

  it("writes one opening line on each copy", async () => {
    const files = await run(build("recipe-opening-lines").request, "lines");
    expect(files).toHaveLength(2);
    for (const file of files) expect(length(file)).toBeCloseTo(12, 0);
    // The line is there at the start and gone after its seconds.
    const frame = (file: string, at: string) =>
      execFileSync("ffmpeg", [
        ...["-hide_banner", "-loglevel", "error", "-ss", at, "-i", file],
        ...["-frames:v", "1", "-vf", "scale=108:192"],
        ...["-f", "rawvideo", "-pix_fmt", "gray", "-"],
      ]);
    const difference = (a: Buffer, b: Buffer) => {
      let total = 0;
      for (let index = 0; index < a.length; index++) total += Math.abs(a[index] - b[index]);
      return total / a.length;
    };
    const source = path.join(dir, "base.mp4");
    expect(difference(frame(files[0], "1"), frame(files[1], "1"))).toBeGreaterThan(1);
    expect(difference(frame(files[0], "1"), frame(source, "1"))).toBeGreaterThan(1);
    expect(difference(frame(files[0], "6"), frame(source, "6"))).toBeLessThan(1);
  }, 180_000);

  it("cuts teasers from a song as MP3s of the length asked", async () => {
    const files = await run(build("recipe-song-teasers").request, "teasers");
    expect(files).toHaveLength(3);
    for (const file of files) {
      expect(file.endsWith(".mp3")).toBe(true);
      expect(length(file)).toBeCloseTo(8, 0);
    }
  }, 180_000);

  it("lays the music under the whole video, looped, without making it longer", async () => {
    const [file] = await run(build(VARIANT_MUSIC_STEP).request, "music");
    // The 4 s track loops under all 12 s, and the copy ends where the video does.
    expect(length(file)).toBeCloseTo(12, 0);
    expect(probe(file, "stream=width,height")).toBe("1080x1920");
    // Where the video itself is quiet (2.8 to 3.4 s), the music is heard.
    const loudness = (source: string) => {
      const out = spawnSync("ffmpeg", [
        ...["-hide_banner", "-ss", "2.9", "-t", "0.4", "-i", source],
        ...["-af", "volumedetect", "-f", "null", "-"],
      ]).stderr.toString();
      return Number(/mean_volume: (-?[\d.]+|-inf) dB/.exec(out)?.[1] ?? -91);
    };
    expect(loudness(path.join(dir, "base.mp4"))).toBeLessThan(-80);
    expect(loudness(file)).toBeGreaterThan(-60);
  }, 180_000);
});
