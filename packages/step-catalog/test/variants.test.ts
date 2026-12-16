import { describe, expect, it } from "vitest";
import {
  clockSeconds,
  endBefore,
  getStep,
  lengthCut,
  mergePieces,
  parseLengths,
  parseStarts,
  readFacts,
  readPauses,
  shapeCode,
  snapToPause,
  startCode,
  StepSetupError,
  takesOf,
  MUSIC_CODE,
  VARIANT_MUSIC_STEP,
  BODY_ONLY,
  variantCodes,
  variantCuts,
  variantRecipes,
} from "../src";
import { type ComposeRequest, at, BASE_PAUSES, FACTS, SAMPLE, build } from "./variants-helpers";

describe("variant steps", () => {
  it("are all in the catalog, with a sample, and build what compose accepts", () => {
    expect(variantRecipes.map((step) => step.id)).toEqual(Object.keys(SAMPLE));
    const compose = getStep("ffmpeg-compose")!;
    for (const step of variantRecipes) {
      expect(getStep(step.id)).toBe(step);
      const { request, labels } = build(step.id);
      expect(() => compose.input.strict().parse(request), step.id).not.toThrow();
      // One code for every file made, so each one is named for what is in it.
      expect(labels, step.id).toHaveLength(request.outputs.length);
    }
  });

  it("names every hook and ending pairing", () => {
    expect(variantCodes(3, 2)).toEqual([
      "h01_c01",
      "h01_c02",
      "h02_c01",
      "h02_c02",
      "h03_c01",
      "h03_c02",
    ]);
    expect(build("recipe-hook-variants").labels).toEqual(variantCodes(3, 2));
    expect(build("recipe-hook-variants", { ending_2_url: undefined }).labels).toEqual([
      "h01_c01",
      "h02_c01",
      "h03_c01",
    ]);
  });

  it("swaps takes in where the base cut pauses, not mid-word", () => {
    expect(
      variantCuts({
        duration: 12,
        openingSeconds: 3,
        endingSeconds: 3,
        hasOtherEndings: true,
        pauses: BASE_PAUSES,
      }),
    ).toEqual({ openingEnd: 3, endingStart: 9 });
    // No pause near: the seconds as set; no other endings: the middle runs to the end.
    expect(
      variantCuts({ duration: 12, openingSeconds: 5, endingSeconds: 3, hasOtherEndings: false }),
    ).toEqual({ openingEnd: 5, endingStart: 12 });
    expect(() =>
      variantCuts({ duration: 4, openingSeconds: 3, endingSeconds: 3, hasOtherEndings: true }),
    ).toThrow(StepSetupError);
  });

  it("puts every take around a base cut that is only the body", () => {
    const body = {
      base_cut: BODY_ONLY,
      hook_1_url: at("hook2.mp4"),
      hook_2_url: at("hook3.mp4"),
      hook_3_url: undefined,
      ending_1_url: at("cta2.mp4"),
      ending_2_url: undefined,
    };
    const { request, labels } = build("recipe-hook-variants", body);
    // Two hooks, one ending: h01 and h02, each with the one ending take.
    expect(labels).toEqual(["h01_c01", "h02_c01"]);
    expect(request.outputs).toHaveLength(2);
    expect(request.inputs.map((input) => input.file_url)).toEqual([
      at("base.mp4"),
      at("hook2.mp4"),
      at("hook3.mp4"),
      at("cta2.mp4"),
    ]);
    // The whole body is used: nothing of it is trimmed off as a hook or an ending.
    expect(request.filters.some(({ filter }) => filter.startsWith("[v0x0]trim"))).toBe(false);
    // No ending takes: the body's own end closes each video.
    expect(build("recipe-hook-variants", { ...body, ending_1_url: undefined }).labels).toEqual([
      "h01_c01",
      "h02_c01",
    ]);
    // Takes 2 on still count with a base cut that has its own hook, but take 1 does not.
    expect(takesOf({ hook_1_url: at("a"), hook_2_url: at("b") })).toEqual({
      bodyOnly: false,
      hooks: ["hook_2_url"],
      endings: [],
    });
    const step = getStep("recipe-hook-variants")!;
    const only = step.input.parse({ video_url: at("base.mp4"), base_cut: BODY_ONLY });
    expect(() => step.toRequest!(only, { video_url: FACTS["base.mp4"] })).toThrow(/hook take/);
  });

  it("needs another take and the base cut's size and length", () => {
    const step = getStep("recipe-hook-variants")!;
    const only = step.input.parse({ video_url: at("base.mp4") });
    expect(() => step.toRequest!(only, { video_url: FACTS["base.mp4"] })).toThrow(/other hook/);
    const input = step.input.parse(SAMPLE["recipe-hook-variants"]);
    expect(() => step.toRequest!(input, {})).toThrow(/length could not be read/);
  });

  it("joins pieces of the same take into one stretch", () => {
    expect(
      mergePieces([{ input: 0, start: 0, end: 3 }, { input: 0, start: 3, end: 9 }, { input: 1 }]),
    ).toEqual([{ input: 0, start: 0, end: 9 }, { input: 1 }]);
  });

  it("snaps to the nearest pause within reach", () => {
    expect(snapToPause(3, BASE_PAUSES)).toBe(3);
    expect(snapToPause(2, BASE_PAUSES)).toBeCloseTo(3.1);
    expect(snapToPause(6, BASE_PAUSES)).toBe(6);
    expect(snapToPause(6, undefined)).toBe(6);
    expect(endBefore(10, BASE_PAUSES)).toBeCloseTo(8.85);
    expect(endBefore(3, BASE_PAUSES)).toBe(3);
    expect(endBefore(20, BASE_PAUSES)).toBe(20);
  });

  it("cuts each length from the start, ending in a pause", () => {
    expect(lengthCut({ duration: 12, target: 10, keepEnding: 0, pauses: BASE_PAUSES })).toEqual([
      { start: 0, end: 8.85 },
    ]);
    // Already short enough: kept whole.
    expect(lengthCut({ duration: 12, target: 30, keepEnding: 0 })).toEqual([{ start: 0, end: 12 }]);
  });

  it("keeps the call to action on the end of a cut", () => {
    // 6 s with the last 3 kept: speech starts again at 9 s, so 3 s of it, plus the start
    // up to 3 s, which falls in the first pause.
    const parts = lengthCut({ duration: 12, target: 6, keepEnding: 3, pauses: BASE_PAUSES });
    expect(parts).toEqual([
      { start: 0, end: 3 },
      { start: 9, end: 12 },
    ]);
    const total = parts.reduce((sum, part) => sum + part.end - part.start, 0);
    expect(total).toBeLessThanOrEqual(6);
  });

  it("reads lengths and starts as people write them", () => {
    expect(parseLengths("60, 15,6, 15, 2")).toEqual([6, 15, 60]);
    expect(parseStarts("0:45, 1:30, 12")).toEqual([45, 90, 12]);
    expect(parseStarts(" ")).toEqual([]);
    expect(startCode(45)).toBe("from0m45s");
    expect(startCode(92.5)).toBe("from1m32s");
    expect(build("recipe-length-cuts").labels).toEqual(["6s", "10s", "30s"]);
    expect(build("recipe-song-teasers", { starts: "0:05, 0:20" }).labels).toEqual([
      "from0m05s",
      "from0m20s",
    ]);
    expect(build("recipe-opening-lines").labels).toEqual(["t01", "t02"]);
    expect(() =>
      getStep("recipe-length-cuts")!.input.parse({ video_url: at("a"), lengths: "a" }),
    ).toThrow();
  });

  it("codes each ad shape the way buyers name them", () => {
    expect(shapeCode(1080, 1920)).toBe("9x16");
    expect(shapeCode(1080, 1350)).toBe("4x5");
    expect(shapeCode(1920, 1080)).toBe("16x9");
    expect(getStep("recipe-blur-fill")!.outputLabels!({ width: 1080, height: 1080 }, 1)).toEqual([
      "1x1",
    ]);
    expect(getStep("recipe-blur-fill")!.labelsFollow).toBe(true);
    expect(getStep("video-caption")!.labelsFollow).toBe(true);
  });

  it("reads only the start of a long video when no ending is kept", () => {
    const { request } = build("recipe-length-cuts", { lengths: "6" });
    expect(request.inputs[0].options).toEqual([{ option: "-t", argument: "7" }]);
    expect(
      build("recipe-length-cuts", { ending_seconds: 3 }).request.inputs[0].options,
    ).toBeUndefined();
  });
});

describe("reading pauses", () => {
  it("turns the toolkit's silence answer into seconds", () => {
    expect(clockSeconds("00:01:02.500")).toBe(62.5);
    expect(clockSeconds(4)).toBe(4);
    expect(
      readPauses([
        { start: "00:00:08.600", end: "00:00:09.200", duration: 0.6 },
        { start: "00:00:02.800", end: "00:00:03.400", duration: 0.6 },
        { start: "bad", end: "00:00:01" },
      ]),
    ).toEqual([
      { start: 2.8, end: 3.4 },
      { start: 8.6, end: 9.2 },
    ]);
  });

  it("asks the toolkit for pauses after the length, only for steps that cut in them", async () => {
    const asked: string[] = [];
    const fetch = (async (address: string) => {
      asked.push(new URL(address).pathname);
      const response = address.endsWith("/v1/media/metadata")
        ? { duration: 12, width: 1080, height: 1920, has_audio: true, has_video: true }
        : [{ start: "00:00:02.800", end: "00:00:03.400", duration: 0.6 }];
      return new Response(JSON.stringify({ code: 200, response }));
    }) as typeof globalThis.fetch;
    const connection = { baseUrl: "https://toolkit.example.com", apiKey: "k" };
    const facts = await readFacts(
      connection,
      getStep("recipe-length-cuts")!,
      { video_url: at("base.mp4") },
      { fetch },
    );
    expect(asked).toEqual(["/v1/media/metadata", "/v1/media/silence"]);
    expect(facts.video_url?.pauses).toEqual([{ start: 2.8, end: 3.4 }]);

    asked.length = 0;
    await readFacts(
      connection,
      getStep("recipe-opening-lines")!,
      { video_url: at("a.mp4") },
      { fetch },
    );
    expect(asked).toEqual(["/v1/media/metadata"]);
  });

  it("leaves pauses out when the toolkit cannot find them, and skips long or silent files", async () => {
    const asked: string[] = [];
    let length = 12;
    let sound = true;
    const fetch = (async (address: string) => {
      const route = new URL(address).pathname;
      asked.push(route);
      if (route === "/v1/media/silence") return new Response("busy", { status: 503 });
      const response = { duration: length, width: 1080, height: 1920, has_audio: sound };
      return new Response(JSON.stringify({ code: 200, response }));
    }) as typeof globalThis.fetch;
    const connection = { baseUrl: "https://toolkit.example.com", apiKey: "k" };
    const step = getStep("recipe-length-cuts")!;
    const input = { video_url: at("base.mp4") };

    const facts = await readFacts(connection, step, input, { fetch });
    expect(facts.video_url).toMatchObject({ duration: 12 });
    expect(facts.video_url).not.toHaveProperty("pauses");

    // Too long to read pauses in, or no sound: the length is all that is asked.
    for ([length, sound] of [
      [60 * 60 * 3, true],
      [12, false],
    ] as const) {
      asked.length = 0;
      await readFacts(connection, step, input, { fetch });
      expect(asked).toEqual(["/v1/media/metadata"]);
    }
  });
});

describe("music under each variant", () => {
  it("adds a music code after the file's own, and only to coded files", () => {
    const step = getStep(VARIANT_MUSIC_STEP)!;
    expect(build(VARIANT_MUSIC_STEP).labels).toEqual([MUSIC_CODE]);
    expect(step.labelsFollow).toBe(true);
    // Filled from the team's music in Settings, and passed over when there is none.
    expect(step.brandInputs).toEqual({ music_url: "music" });
    expect(step.skipsWithout).toBe("music_url");
    expect(step.input.safeParse({ video_url: at("base.mp4") }).success).toBe(true);
  });

  it("loops the track to the video's length and keeps the picture as it is", () => {
    const { request } = build(VARIANT_MUSIC_STEP);
    expect(request.inputs[1]).toEqual({
      file_url: at("loop.mp3"),
      options: [{ option: "-stream_loop", argument: -1 }],
    });
    const graph = request.filters.map((item) => item.filter).join(";");
    expect(graph).toContain("atrim=duration=12");
    expect(graph).toContain("volume=0.25");
    expect(graph).toContain("sidechaincompress");
    expect(graph).toContain("amix=inputs=2:duration=first:dropout_transition=0:normalize=0");
    expect(request.outputs[0].options).toContainEqual({ option: "-c:v", argument: "copy" });
    expect(request.outputs[0].options).toContainEqual({ option: "-map", argument: "[mixed]" });
  });

  it("gives a silent video the music on its own", () => {
    const step = getStep(VARIANT_MUSIC_STEP)!;
    const input = step.input.parse(SAMPLE[VARIANT_MUSIC_STEP]);
    const request = step.toRequest!(input, {
      video_url: { ...FACTS["base.mp4"], hasAudio: false },
    }) as ComposeRequest;
    expect(request.filters).toHaveLength(1);
    expect(request.filters[0].filter).toContain("volume=1,");
    expect(request.outputs[0].options).toContainEqual({ option: "-map", argument: "[music]" });
  });

  it("says plainly when there is no music or no length to fit it to", () => {
    const step = getStep(VARIANT_MUSIC_STEP)!;
    const noMusic = step.input.parse({ video_url: at("base.mp4") });
    expect(() => step.toRequest!(noMusic, { video_url: FACTS["base.mp4"] })).toThrow(
      StepSetupError,
    );
    const input = step.input.parse(SAMPLE[VARIANT_MUSIC_STEP]);
    expect(() => step.toRequest!(input, {})).toThrow("The video's length could not be read.");
  });
});
