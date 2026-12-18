import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { allSteps, composeProblem, getStep, logoBoxPixels, StepSetupError } from "../src";

const step = getStep("recipe-hide-logo")!;
const box = { left: 3.1, top: 78.9, width: 38.3, height: 13.9 };
const blanks = { video_url: "https://files.test/talk.mp4", ...box };
const facts = { video_url: { width: 1280, height: 720 } };

type Request = {
  inputs: { file_url: string }[];
  filters: { filter: string }[];
  outputs: { options: { option: string; argument?: string | number }[] }[];
};
const build = (input: Record<string, unknown>, read = facts) =>
  step.toRequest!(step.input.parse(input), read) as Request;

describe("Hide a logo in the footage", () => {
  it("is a step a team can add", () => {
    expect(allSteps.some((s) => s.id === "recipe-hide-logo")).toBe(true);
    expect(step.readsFirst).toEqual(["video_url"]);
    expect(step.primaryInput).toBe("video_url");
  });

  it("turns the box from percent of the frame into delogo pixels", () => {
    const request = build(blanks);
    expect(request.filters[0].filter).toBe("[0:v]delogo=x=39:y=568:w=491:h=101[v]");
    expect(request.outputs[0].options).toEqual(
      expect.arrayContaining([
        { option: "-map", argument: "[v]" },
        { option: "-map", argument: "0:a?" },
        { option: "-c:a", argument: "copy" },
      ]),
    );
    expect(composeProblem(request)).toBeNull();
  });

  it("keeps the box one pixel inside every edge, which delogo needs", () => {
    expect(logoBoxPixels({ left: 0, top: 0, width: 100, height: 100 }, 1280, 720)).toEqual({
      x: 1,
      y: 1,
      w: 1278,
      h: 718,
    });
  });

  it("refuses a box outside the picture", () => {
    expect(() => logoBoxPixels({ left: 100, top: 50, width: 10, height: 10 }, 1280, 720)).toThrow(
      StepSetupError,
    );
  });

  it("refuses to guess when the video's size could not be read", () => {
    expect(() => build(blanks, { video_url: {} } as never)).toThrow(StepSetupError);
  });

  it("refuses values outside 0 to 100 percent", () => {
    expect(step.input.safeParse({ ...blanks, width: 140 }).success).toBe(false);
  });

  const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
  it.skipIf(!hasFfmpeg)("hides the logo: the box comes out unlike the logo FFmpeg drew", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hide-logo-"));
    const input = path.join(dir, "in.mp4");
    const output = path.join(dir, "out.mp4");
    // A grey picture with a white "logo" box in the lower left, where the test box is.
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=gray:s=1280x720:d=1",
      "-vf",
      "drawbox=x=60:y=590:w=440:h=60:color=white:t=fill",
      "-pix_fmt",
      "yuv420p",
      input,
    ]);
    const request = build(blanks);
    const options = request.outputs[0].options.flatMap((o) =>
      o.argument === undefined ? [o.option] : [o.option, String(o.argument)],
    );
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-i",
      input,
      "-filter_complex",
      request.filters[0].filter,
      ...options,
      output,
    ]);
    // Average brightness of the logo's spot: white (235) before, close to the grey around it after.
    const spot = (file: string) =>
      execFileSync("ffmpeg", [
        "-loglevel",
        "error",
        "-i",
        file,
        "-vf",
        "crop=440:60:60:590,scale=1:1,format=gray",
        "-frames:v",
        "1",
        "-f",
        "rawvideo",
        "-",
      ])[0];
    expect(spot(input)).toBeGreaterThan(200);
    expect(spot(output)).toBeLessThan(150);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
