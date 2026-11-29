import { execFile, execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  chapterStarts,
  getStep,
  PROGRESS_BAR_STEP,
  StepSetupError,
  userInputJsonSchema,
} from "../src";

type Option = { option: string; argument?: string | number };
type ComposeRequest = {
  inputs: { file_url: string; options?: Option[] }[];
  filters: { filter: string }[];
  outputs: { options: Option[] }[];
};

const VIDEO = "https://files.example.com/main.mp4";
const FACTS = { video_url: { duration: 4, width: 640, height: 360, fps: 25, hasAudio: true } };

function build(extra: Record<string, unknown> = {}, facts: object = FACTS) {
  const step = getStep(PROGRESS_BAR_STEP)!;
  const input = step.input.parse({ video_url: VIDEO, ...extra }) as Record<string, unknown>;
  return step.toRequest!(input, facts as never) as ComposeRequest;
}
const graph = (request: ComposeRequest) => request.filters.map((one) => one.filter).join(";");

describe("Add A Progress Bar", () => {
  it("is in the catalog, takes the brand colour and asks only for the video", () => {
    const step = getStep(PROGRESS_BAR_STEP)!;
    expect(step.brandInputs).toEqual({ bar_color: "color" });
    expect(step.readsFirst).toEqual(["video_url"]);
    expect((userInputJsonSchema(step) as { required?: string[] }).required).toEqual(["video_url"]);
  });

  it("builds a request the compose route accepts", () => {
    const compose = getStep("ffmpeg-compose")!;
    expect(() => compose.input.strict().parse(build())).not.toThrow();
  });

  it("fills to the end exactly when the video ends", () => {
    expect(graph(build())).toContain("overlay=x='-w+W*t/4'");
    expect(graph(build({ place: "top" }))).toContain(":y=0:");
    expect(graph(build({ track: "none" }))).not.toContain("drawbox");
  });

  it("marks each chapter start that falls inside the video", () => {
    expect(chapterStarts("0:01, 2, 0:00, 9:00, 2", 4)).toEqual([1, 2]);
    expect(chapterStarts("1:02:03", 4000)).toEqual([3723]);
    const marked = graph(build({ chapters: "0:01, 0:02", track: "none" }));
    expect(marked.match(/drawbox/g)).toHaveLength(2);
  });

  it("refuses colours and chapter text that could break out of the filter graph", () => {
    const step = getStep(PROGRESS_BAR_STEP)!;
    expect(() => step.input.parse({ video_url: VIDEO, bar_color: "red:x=0" })).toThrow();
    expect(() => step.input.parse({ video_url: VIDEO, chapters: "1;drawtext" })).toThrow();
  });

  it("says what it needs when the video could not be read", () => {
    expect(() => build({}, {})).toThrow(StepSetupError);
  });
});

const runFile = promisify(execFile);
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

describe.skipIf(!hasFfmpeg)("Add A Progress Bar on a real FFmpeg", () => {
  let dir = "";
  const ffmpeg = (args: string[]) =>
    runFile("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args], {
      timeout: 120_000,
    });
  /** The colour of one pixel of the frame at `at` seconds, as "r g b". */
  const pixel = (file: string, at: number, x: number, y: number) => [
    ...execFileSync("ffmpeg", [
      ...["-hide_banner", "-loglevel", "error", "-nostdin", "-ss", String(at), "-i", file],
      ...["-vf", `crop=2:2:${x}:${y}`, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24"],
      "-",
    ]),
  ];

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "progress-"));
    await ffmpeg([
      ...["-f", "lavfi", "-i", "color=c=black:size=640x360:rate=25:duration=4"],
      ...["-f", "lavfi", "-i", "sine=frequency=440:duration=4"],
      ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac"],
      path.join(dir, "main.mp4"),
    ]);
  }, 120_000);

  afterAll(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it("draws a bar that has filled half way at half time", async () => {
    const request = build({ bar_color: "#FF0000", track: "none" });
    const out = path.join(dir, "out.mp4");
    const args: string[] = ["-i", path.join(dir, "main.mp4")];
    args.push("-filter_complex", graph(request));
    for (const item of request.outputs[0].options) {
      args.push(item.option);
      if (item.argument !== undefined) args.push(String(item.argument));
    }
    await ffmpeg([...args, out]);
    // Two seconds in, the bar at the bottom covers the left half and not the right.
    const [leftRed] = pixel(out, 2, 160, 357);
    const [rightRed] = pixel(out, 2, 480, 357);
    expect(leftRed).toBeGreaterThan(180);
    expect(rightRed).toBeLessThan(60);
  }, 120_000);
});
