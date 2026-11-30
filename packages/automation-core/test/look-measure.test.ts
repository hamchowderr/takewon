import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  captionMeasureRequest,
  measureCaptionColours,
  measureSize,
  readLookAnswer,
  withMeasuredColours,
} from "../src";

type Rgb = [number, number, number];

/** A caption crop: a box with letter strokes, the first `brightShare` of them bright. */
function crop(box: Rgb, bright: Rgb, dim: Rgb | null, brightShare = 0.3, width = 160, height = 16) {
  const bytes = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Thin strokes: two pixels on, three off, in the middle rows.
      const stroke = y > 3 && y < height - 4 && x % 5 < 2;
      const colour = !stroke ? box : x < width * brightShare || !dim ? bright : dim;
      bytes.set(colour, (y * width + x) * 3);
    }
  }
  return bytes;
}

describe("measuring a caption's colours", () => {
  it("finds the box and the spoken word brighter than the dimmed ones", () => {
    const measured = measureCaptionColours(
      crop([32, 55, 43], [217, 227, 221], [110, 128, 115]),
      160,
      16,
    );
    expect(measured).toEqual({ box: "#20372B", bright: "#D9E3DD", dim: "#6E8073" });
  });

  it("says one tone when every word is drawn alike", () => {
    const measured = measureCaptionColours(crop([0, 0, 0], [255, 255, 255], null), 160, 16);
    expect(measured).toEqual({ box: "#000000", bright: "#FFFFFF", dim: null });
  });

  it("gives up on a crop with no letters in it", () => {
    const plain = new Uint8Array(160 * 16 * 3).fill(40);
    expect(measureCaptionColours(plain, 160, 16)).toBeNull();
    expect(measureCaptionColours(new Uint8Array(12), 2, 2)).toBeNull();
  });

  it("puts measured colours in place of the model's guesses", () => {
    const look = {
      style: "classic" as const,
      box: true,
      box_color: "#1C3627",
      line_color: "#F4F1E8",
    };
    expect(
      withMeasuredColours(look, { box: "#20372B", bright: "#D9E3DD", dim: "#6E8073" }),
    ).toEqual({
      style: "highlight",
      box: true,
      box_color: "#20372B",
      line_color: "#6E8073",
      word_color: "#D9E3DD",
    });
    expect(
      withMeasuredColours({ style: "classic" }, { box: "#000000", bright: "#FFFFFF", dim: null }),
    ).toEqual({
      style: "classic",
      line_color: "#FFFFFF",
    });
  });
});

describe("the spot to measure", () => {
  const facts = { width: 720, height: 1280, duration: 30, shotSeconds: null };

  it("is read from a model that watched the video, with a box, a font and a pop", () => {
    const read = readLookAnswer(
      JSON.stringify({
        fill: "crop",
        captions: {
          effect: "classic",
          box: true,
          box_color: "#1c3627",
          font: "serif",
          font_name: "Cinzel",
          pop: true,
          dimmed: true,
          at: 1,
          box_2d: [678, 301, 730, 680],
        },
      }),
      facts,
    )!;
    expect(read.captions).toMatchObject({
      style: "highlight",
      box: true,
      box_color: "#1C3627",
      font_family: "Libre Baskerville",
      pop: true,
      outline_width: 0,
    });
    expect(read.captions!.outline_color).toBeUndefined();
    expect(read.captionSpot).toEqual({ at: 1, box: [678, 301, 730, 680] });
  });

  it("is read from one of the sheet's frames when the model looked at the sheet", () => {
    const read = readLookAnswer(
      JSON.stringify({ captions: { effect: "highlight", frame: 2, box_2d: [600, 100, 700, 900] } }),
      facts,
    )!;
    // Frame 2 of 6 on a 30 s sample: 1 s in, then one frame every 5 s.
    expect(read.captionSpot).toEqual({ at: 6, box: [600, 100, 700, 900] });
  });

  it("is left out when the box is missing, too small or out of range", () => {
    for (const captions of [
      { effect: "highlight", at: 1 },
      { effect: "highlight", at: 1, box_2d: [600, 100, 605, 900] },
      { effect: "highlight", at: 99, box_2d: [600, 100, 700, 900] },
      { effect: "highlight", at: 1, box_2d: [600, 100, 700, 1200] },
    ]) {
      expect(readLookAnswer(JSON.stringify({ captions }), facts)!.captionSpot).toBeUndefined();
    }
  });

  it("is cropped from one frame as small raw pixels", () => {
    const spot = { at: 1, box: [678, 301, 730, 680] as [number, number, number, number] };
    expect(measureSize(spot, 720, 1280)).toEqual({ width: 160, height: 40 });
    const request = captionMeasureRequest("https://x/v.mp4", spot, { width: 720, height: 1280 });
    expect(request).toMatchObject({
      inputs: [{ file_url: "https://x/v.mp4", options: [{ option: "-ss", argument: 1 }] }],
      filters: [
        { filter: "[0:v]crop=iw*0.379:ih*0.052:iw*0.301:ih*0.678,scale=160:40:flags=area[v]" },
      ],
    });
    expect(JSON.stringify(request)).toContain('"argument":"rawvideo"');
  });
});

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

describe.skipIf(!hasFfmpeg)("measuring a caption on a real FFmpeg", () => {
  it("crops the spot the model named and reads the box, spoken and dimmed colours", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "measure-"));
    try {
      // A vertical video with a dark green caption box low down: the first word light,
      // the rest dimmer, drawn as blocks the way letters fill a crop.
      const video = path.join(dir, "sample.mp4");
      const words = [0, 1, 2, 3, 4, 5]
        .map((n) => {
          const colour = n < 2 ? "0xD9E3DD" : "0x6E8073";
          return `drawbox=x=${330 + n * 70}:y=1330:w=40:h=50:color=${colour}:t=fill`;
        })
        .join(",");
      execFileSync("ffmpeg", [
        ...["-hide_banner", "-loglevel", "error", "-y"],
        ...["-f", "lavfi", "-i", "color=c=0x8899AA:size=1080x1920:rate=25:duration=2"],
        ...["-vf", `drawbox=x=300:y=1300:w=480:h=110:color=0x20372B:t=fill,${words}`],
        ...["-c:v", "libx264", "-preset", "ultrafast", "-crf", "1", "-pix_fmt", "yuv444p", video],
      ]);
      const spot = { at: 1, box: [677, 278, 734, 722] as [number, number, number, number] };
      const request = captionMeasureRequest(video, spot, { width: 1080, height: 1920 }) as {
        inputs: { file_url: string; options: { option: string; argument: unknown }[] }[];
        filters: { filter: string }[];
        outputs: { options: { option: string; argument: unknown }[] }[];
      };
      const out = path.join(dir, "spot.raw");
      execFileSync("ffmpeg", [
        ...["-hide_banner", "-loglevel", "error", "-y"],
        ...request.inputs[0]!.options.flatMap((one) => [one.option, String(one.argument)]),
        ...["-i", request.inputs[0]!.file_url],
        ...["-filter_complex", request.filters[0]!.filter],
        ...request.outputs[0]!.options.flatMap((one) => [one.option, String(one.argument)]),
        out,
      ]);
      const bytes = new Uint8Array(fs.readFileSync(out));
      const size = measureSize(spot, 1080, 1920);
      expect(bytes.length).toBe(size.width * size.height * 3);
      const measured = measureCaptionColours(bytes, size.width, size.height)!;
      const near = (got: string, want: string) => {
        const a = Number.parseInt(got.slice(1), 16);
        const b = Number.parseInt(want.slice(1), 16);
        const parts = (n: number) => [n >> 16, (n >> 8) & 255, n & 255];
        return Math.max(...parts(a).map((c, i) => Math.abs(c - parts(b)[i]!)));
      };
      expect(near(measured.box, "#20372B")).toBeLessThan(12);
      expect(near(measured.bright, "#D9E3DD")).toBeLessThan(24);
      expect(near(measured.dim!, "#6E8073")).toBeLessThan(24);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
