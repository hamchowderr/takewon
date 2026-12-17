import { execFile, execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getStep,
  HOOK_TITLE_STEP,
  hookLayout,
  hookLines,
  StepSetupError,
  userInputJsonSchema,
  wordsColourOn,
} from "../src";

type Option = { option: string; argument?: string | number };
type ComposeRequest = {
  inputs: { file_url: string; options?: Option[] }[];
  filters: { filter: string }[];
  outputs: { options: Option[] }[];
};

const VIDEO = "https://files.example.com/clip.mp4";
const TALL = { video_url: { duration: 5, width: 360, height: 640, fps: 25, hasAudio: true } };
const TITLE = "Pre-sold $80K before building the software";

function build(extra: Record<string, unknown> = {}, facts: object = TALL) {
  const step = getStep(HOOK_TITLE_STEP)!;
  const input = step.input.parse({ video_url: VIDEO, title: TITLE, ...extra }) as Record<
    string,
    unknown
  >;
  return step.toRequest!(input, facts as never) as ComposeRequest;
}
const graph = (request: ComposeRequest) => request.filters.map((one) => one.filter).join(";");

describe("Hook Title At The Start", () => {
  it("takes the brand colour and font, the run's file name and each clip's title", () => {
    const step = getStep(HOOK_TITLE_STEP)!;
    expect(step.brandInputs).toEqual({ box_color: "color", font: "font" });
    expect(step.startInputs).toEqual({ file_name: "file_name" });
    expect(step.clipInputs).toEqual({ title: "clip_title" });
    expect(step.readsFirst).toEqual(["video_url"]);
    expect((userInputJsonSchema(step) as { required?: string[] }).required).toEqual(["video_url"]);
  });

  it("builds a request the compose route accepts", () => {
    const compose = getStep("ffmpeg-compose")!;
    expect(() => compose.input.strict().parse(build())).not.toThrow();
  });

  it("shows the title only for the seconds asked, 3 by default", () => {
    expect(graph(build())).toContain("enable='lt(t,3)'");
    expect(graph(build({ seconds: 5 }))).toContain("enable='lt(t,5)'");
    expect(() => build({ seconds: 30 })).toThrow();
  });

  it("wraps a long title onto lines that fit a tall clip, three at most", () => {
    expect(hookLines(TITLE, 22)).toEqual(["Pre-sold $80K before", "building the software"]);
    const long = hookLines("one two three four five six seven eight nine ten eleven twelve", 10);
    expect(long).toHaveLength(3);
    expect(long[2].endsWith("…")).toBe(true);
    expect(graph(build()).match(/drawtext/g)).toHaveLength(2);
    // Lines come out even, so the last is never one lonely word.
    const even = hookLines("Why picking a niche beats chasing every client", 22);
    expect(even).toHaveLength(3);
    expect(Math.min(...even.map((line) => line.length))).toBeGreaterThanOrEqual(12);
  });

  it("uses the name of the run's file when there is no title", () => {
    expect(graph(build({ title: "", file_name: "how-we-price.mp4" }))).toContain("how we price");
    expect(() => build({ title: "" })).toThrow(StepSetupError);
  });

  it("picks words that read on the box", () => {
    expect(wordsColourOn("white")).toBe("black");
    expect(wordsColourOn("#FFCC00")).toBe("black");
    expect(wordsColourOn("#1E3A8A")).toBe("white");
    expect(wordsColourOn("black")).toBe("white");
    expect(graph(build({ box_color: "#1E3A8A" }))).toContain("fontcolor=white");
    expect(graph(build({ box_color: "#1E3A8A", text_color: "yellow" }))).toContain(
      "fontcolor=yellow",
    );
  });

  it("refuses colours and fonts that could break out of the filter graph", () => {
    const step = getStep(HOOK_TITLE_STEP)!;
    expect(() => step.input.parse({ video_url: VIDEO, box_color: "red:x=0" })).toThrow();
    expect(() => step.input.parse({ video_url: VIDEO, font: "A';drawtext" })).toThrow();
  });

  it("says what it needs when the video's size could not be read", () => {
    expect(() => build({}, {})).toThrow(StepSetupError);
  });
});

const runFile = promisify(execFile);
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

describe.skipIf(!hasFfmpeg)("Hook Title At The Start on a real FFmpeg", () => {
  let dir = "";
  const ffmpeg = (args: string[]) =>
    runFile("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args], {
      timeout: 120_000,
    });
  /** How many pixels of a row band at `at` seconds are near white. */
  const whiteIn = (file: string, at: number, y: number, h: number) => {
    const raw = execFileSync("ffmpeg", [
      ...["-hide_banner", "-loglevel", "error", "-nostdin", "-ss", String(at), "-i", file],
      ...["-vf", `crop=360:${h}:0:${y}`, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray"],
      "-",
    ]);
    return [...raw].filter((value) => value > 230).length;
  };

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "hook-title-"));
    await ffmpeg([
      ...["-f", "lavfi", "-i", "color=c=0x202020:size=360x640:rate=25:duration=5"],
      ...["-f", "lavfi", "-i", "sine=frequency=440:duration=5"],
      ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac"],
      path.join(dir, "clip.mp4"),
    ]);
  }, 120_000);

  afterAll(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it("draws the title box at the top for the first seconds, then the picture is clear", async () => {
    const request = build({ box_color: "white" });
    const out = path.join(dir, "out.mp4");
    const args: string[] = ["-i", path.join(dir, "clip.mp4")];
    args.push("-filter_complex", graph(request));
    for (const item of request.outputs[0].options) {
      args.push(item.option);
      if (item.argument !== undefined) args.push(String(item.argument));
    }
    await ffmpeg([...args, out]);
    // The top fifth has a white box at 1 second and none at 4; the bottom never does.
    expect(whiteIn(out, 1, 0, 128)).toBeGreaterThan(2000);
    expect(whiteIn(out, 4, 0, 128)).toBe(0);
    expect(whiteIn(out, 1, 400, 200)).toBe(0);
    // The sound is kept.
    const streams = execFileSync("ffprobe", [
      ...["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", out],
    ]).toString();
    expect(streams).toContain("audio");
  }, 120_000);
});

describe("hookLayout", () => {
  it("keeps a tall clip's title below the apps' buttons and inside the width", () => {
    const layout = hookLayout("Profit is not the purpose of your business", 1080, 1920);
    expect(layout.top).toBe(Math.round(1920 * 0.13));
    expect(layout.size).toBeLessThanOrEqual(Math.round(1920 * 0.042));
    const widest = Math.max(...layout.lines.map((line) => line.length));
    expect(widest * layout.size * 0.55).toBeLessThanOrEqual(1080 * 0.84 + 1);
  });

  it("uses longer lines and a higher place on a wide clip", () => {
    const words = "Why picking a niche beats chasing every client";
    const wide = hookLayout(words, 1920, 1080);
    const tall = hookLayout(words, 1080, 1920);
    expect(wide.lines.length).toBeLessThanOrEqual(tall.lines.length);
    expect(wide.top).toBe(Math.round(1080 * 0.07));
    expect(wide.step).toBeGreaterThan(wide.size);
  });
});

describe("hook title in the captions' place", () => {
  it("sits low in a tall clip, clear of a face in the top half", () => {
    const layout = hookLayout("Profit is not the purpose of your business", 1080, 1920, "captions");
    expect(layout.top).toBeGreaterThan(1920 * 0.6);
    expect(layout.top + layout.lines.length * layout.step).toBeLessThan(1920 * 0.92);
  });

  it("is chosen with the step's Where setting", () => {
    const step = getStep(HOOK_TITLE_STEP)!;
    const request = step.toRequest!(
      step.input.parse({
        video_url: "https://x.test/a.mp4",
        title: "Profit is not the purpose of your business",
        place: "captions",
      }),
      { video_url: { width: 1080, height: 1920 } },
    ) as { filters: { filter: string }[] };
    const ys = [...request.filters[0]!.filter.matchAll(/:y=(\d+)/g)].map((m) => Number(m[1]));
    expect(Math.min(...ys)).toBeGreaterThan(1920 * 0.6);
  });
});
