import { execFile, execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  getStep,
  quietestStart,
  SPOTIFY_CANVAS_STEP,
  StepSetupError,
  stretchNeeded,
  timeOf,
  userInputJsonSchema,
} from "../src";

type Option = { option: string; argument?: string | number };
type ComposeRequest = {
  inputs: { file_url: string; options?: Option[] }[];
  filters: { filter: string }[];
  outputs: { options: Option[] }[];
};

const MEDIA = "https://files.example.com/video.mp4";
const VIDEO = { duration: 14, width: 1280, height: 720, fps: 25, hasVideo: true, cuts: [2, 9] };
const PICTURE = { width: 600, height: 600, hasVideo: true };

function build(extra: Record<string, unknown> = {}, facts: object = { media_url: VIDEO }) {
  const step = getStep(SPOTIFY_CANVAS_STEP)!;
  const input = step.input.parse({ media_url: MEDIA, ...extra }) as Record<string, unknown>;
  return step.toRequest!(input, facts as never) as ComposeRequest;
}
const graph = (request: ComposeRequest) => request.filters.map((one) => one.filter).join(";");
const option = (request: ComposeRequest, name: string) =>
  request.outputs[0].options.find((one) => one.option === name)?.argument;

describe("Make A Spotify Canvas", () => {
  it("is in the catalog, reads the file's cuts and asks only for the file", () => {
    const step = getStep(SPOTIFY_CANVAS_STEP)!;
    expect(step.readsFirst).toEqual(["media_url"]);
    expect(step.readsCuts).toEqual(["media_url"]);
    expect((userInputJsonSchema(step) as { required?: string[] }).required).toEqual(["media_url"]);
  });

  it("builds requests the compose route accepts, for a video and a picture", () => {
    const compose = getStep("ffmpeg-compose")!;
    for (const loop of ["continuous", "rebound", "hard cut"]) {
      expect(() => compose.input.strict().parse(build({ loop }))).not.toThrow();
    }
    expect(() => compose.input.strict().parse(build({}, { media_url: PICTURE }))).not.toThrow();
  });

  it("keeps to Spotify's length: 3 to 8 seconds, 8 unless asked", () => {
    const step = getStep(SPOTIFY_CANVAS_STEP)!;
    // 25 frames a second: 200 frames is 8 seconds, 125 is 5.
    expect(option(build(), "-frames:v")).toBe(200);
    expect(option(build({ length: 5 }), "-frames:v")).toBe(125);
    expect(() => step.input.parse({ media_url: MEDIA, length: 9 })).toThrow();
    expect(() => step.input.parse({ media_url: MEDIA, length: 2 })).toThrow();
  });

  it("never runs past 8 seconds, even from a 29.97 frames a second video", () => {
    const request = build({}, { media_url: { ...VIDEO, fps: 29.97 } });
    expect(option(request, "-r")).toBe(30);
    expect(option(request, "-frames:v")).toBe(240);
    expect(option(build({}, { media_url: PICTURE }), "-frames:v")).toBe(240);
  });

  it("makes a 608 by 1080 file with no sound", () => {
    const request = build();
    expect(graph(request)).toContain(`crop=${CANVAS_WIDTH}:${CANVAS_HEIGHT}`);
    expect(request.outputs[0].options.some((one) => one.option === "-an")).toBe(true);
  });

  it("takes the middle of the longest stretch with no camera cut", () => {
    // Cuts at 2 and 9: the stretch 2 to 9 is longest; a 5 second continuous loop needs 6.
    expect(quietestStart([2, 9], 14, stretchNeeded("continuous", 5))).toBeCloseTo(2.5);
    expect(graph(build({ length: 5 }))).toContain("trim=start=2.5:end=8.5");
    // No cuts read: the middle of the video.
    expect(quietestStart([], 20, 8)).toBe(6);
    // The longest stretch is too short: it starts there and runs on.
    expect(quietestStart([1, 3], 12, 9)).toBe(3);
  });

  it("skips opening titles and end credits in a long video", () => {
    // 300 s video: a 70 s uncut credit roll from 230 s, a 50 s shot from 60 s.
    const start = quietestStart([20, 60, 110, 140, 170, 200, 230], 300, 9);
    expect(start).toBeCloseTo(60 + (50 - 9) / 2);
    // No cuts: the middle of the searched part, never the credits.
    expect(quietestStart([], 300, 9)).toBeCloseTo((30 + 255 - 9) / 2);
  });

  it("starts where it is told, inside the video", () => {
    expect(timeOf("1:05")).toBe(65);
    expect(timeOf("abc")).toBeUndefined();
    expect(graph(build({ start: "0:04", loop: "hard cut" }))).toContain("trim=start=4:end=12");
    expect(graph(build({ start: "0:13", loop: "hard cut" }))).toContain("trim=start=6:end=14");
  });

  it("loops the way Spotify names each style", () => {
    expect(graph(build({ loop: "continuous" }))).toContain("xfade=transition=fade");
    expect(graph(build({ loop: "rebound" }))).toContain("reverse");
    expect(graph(build({ loop: "hard cut" }))).not.toMatch(/xfade|reverse/);
  });

  it("makes a shorter loop from a video shorter than the loop needs", () => {
    const short = { media_url: { ...VIDEO, duration: 4, cuts: [] } };
    expect(Number(option(build({}, short), "-frames:v"))).toBeLessThanOrEqual(4 * 25);
    expect(() => build({}, { media_url: { ...VIDEO, duration: 2 } })).toThrow(StepSetupError);
  });

  it("zooms a picture in and back out", () => {
    const request = build({}, { media_url: PICTURE });
    expect(request.inputs[0].options?.map((one) => one.option)).toContain("-loop");
    expect(graph(request)).toContain("cos(2*PI*t/8)");
  });

  it("says what it needs when the file is sound only or unread", () => {
    expect(() => build({}, {})).toThrow(StepSetupError);
    expect(() => build({}, { media_url: { duration: 30, hasVideo: false } })).toThrow(
      StepSetupError,
    );
    expect(() => build({ start: "soon" })).toThrow();
  });
});

const runFile = promisify(execFile);
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

describe.skipIf(!hasFfmpeg)("Make A Spotify Canvas on a real FFmpeg", () => {
  let dir = "";
  const ffmpeg = (args: string[]) =>
    runFile("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args], {
      timeout: 120_000,
    });
  const probe = (file: string) =>
    JSON.parse(
      execFileSync("ffprobe", [
        ...["-v", "error", "-show_streams", "-show_format", "-of", "json", file],
      ]).toString(),
    ) as {
      streams: { codec_type: string; codec_name: string; width?: number; height?: number }[];
      format: { duration: string };
    };
  /** Frame number `n`, made small and grey, as bytes. */
  const frame = (file: string, n: number) =>
    execFileSync("ffmpeg", [
      ...["-hide_banner", "-loglevel", "error", "-nostdin", "-i", file],
      ...["-vf", `select=eq(n\\,${n}),scale=32:56,format=gray`, "-frames:v", "1"],
      ...["-f", "rawvideo", "-"],
    ]);
  const frames = (file: string) =>
    Number(
      execFileSync("ffprobe", [
        ...["-v", "error", "-count_frames", "-select_streams", "v:0"],
        ...["-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", file],
      ])
        .toString()
        .trim(),
    );
  const difference = (a: Buffer, b: Buffer) =>
    a.reduce((sum, value, index) => sum + Math.abs(value - b[index]), 0) / a.length;

  /** Runs a request the way the toolkit's compose route does, from local files. */
  async function run(request: ComposeRequest, files: string[], name: string) {
    const out = path.join(dir, name);
    const args: string[] = [];
    request.inputs.forEach((input, index) => {
      for (const item of input.options ?? []) {
        args.push(item.option);
        if (item.argument !== undefined) args.push(String(item.argument));
      }
      args.push("-i", files[index]);
    });
    args.push("-filter_complex", graph(request));
    for (const item of request.outputs[0].options) {
      args.push(item.option);
      if (item.argument !== undefined) args.push(String(item.argument));
    }
    await ffmpeg([...args, out]);
    return out;
  }

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "canvas-"));
    // A moving test picture that brightens all the way through, with a tone, so the
    // loop's two ends differ unless it is looped.
    await ffmpeg([
      ...[
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=1280x720:rate=25:duration=14,eq=brightness=-0.4+0.06*t:eval=frame",
      ],
      ...["-f", "lavfi", "-i", "sine=frequency=440:duration=14"],
      ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac"],
      path.join(dir, "video.mp4"),
    ]);
    await ffmpeg([
      ...["-f", "lavfi", "-i", "testsrc2=size=600x600", "-frames:v", "1"],
      path.join(dir, "cover.png"),
    ]);
  }, 120_000);

  afterAll(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it("makes a file Spotify takes: 608x1080 H.264, 8 seconds, no sound", async () => {
    const out = await run(build(), [path.join(dir, "video.mp4")], "continuous.mp4");
    const info = probe(out);
    expect(info.streams.map((one) => one.codec_type)).toEqual(["video"]);
    expect(info.streams[0]).toMatchObject({ codec_name: "h264", width: 608, height: 1080 });
    expect(Number(info.format.duration)).toBeGreaterThanOrEqual(7.9);
    expect(Number(info.format.duration)).toBeLessThanOrEqual(8.05);
  }, 120_000);

  it("ends a continuous loop on the frame it starts from", async () => {
    const out = await run(build(), [path.join(dir, "video.mp4")], "seam.mp4");
    // From the last frame back to the first moves no more than one frame to the next,
    // while a hard cut jumps.
    const last = frames(out) - 1;
    const step = difference(frame(out, 0), frame(out, 1));
    expect(difference(frame(out, last), frame(out, 0))).toBeLessThan(step * 1.5);
    const cut = await run(build({ loop: "hard cut" }), [path.join(dir, "video.mp4")], "cut.mp4");
    const jump = difference(frame(cut, frames(cut) - 1), frame(cut, 0));
    expect(jump).toBeGreaterThan(step * 2);
  }, 120_000);

  it("plays a rebound forwards then back", async () => {
    const out = await run(build({ loop: "rebound" }), [path.join(dir, "video.mp4")], "back.mp4");
    // Frame 10 going forwards is the one shown that far from the end coming back.
    const count = frames(out);
    expect(difference(frame(out, 10), frame(out, count - 10))).toBeLessThan(
      difference(frame(out, 10), frame(out, 40)) / 3,
    );
  }, 120_000);

  it("zooms cover art and returns to where it began", async () => {
    const request = build({}, { media_url: PICTURE });
    const out = await run(request, [path.join(dir, "cover.png")], "cover.mp4");
    const info = probe(out);
    expect(info.streams[0]).toMatchObject({ width: 608, height: 1080 });
    const count = frames(out);
    expect(count).toBe(240);
    const seam = difference(frame(out, 0), frame(out, count - 1));
    const middle = difference(frame(out, 0), frame(out, count / 2));
    expect(seam).toBeLessThan(middle / 3);
  }, 120_000);
});
