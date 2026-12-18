import { describe, expect, it } from "vitest";
import {
  BEAT_CUT_STEP,
  beatCuts,
  barEnergy,
  beatGrid,
  beatRecipes,
  callStep,
  getStep,
  isPicture,
  mixedOrder,
  readBeats,
  readFacts,
  StepSetupError,
} from "../src";
import { type ComposeRequest, at, song, build } from "./beats-helpers";

describe("Cut To The Beat", () => {
  it("is in the catalog, reads the music's beats, and builds what compose accepts", () => {
    const step = getStep(BEAT_CUT_STEP)!;
    expect(beatRecipes).toContain(step);
    expect(step.readsFirst).toEqual(["music_url"]);
    expect(step.readsBeats).toEqual(["music_url"]);
    expect(step.brandInputs).toEqual({ music_url: "music" });
    expect(step.listInput).toEqual({ field: "video_urls", itemKey: "video_url" });
    expect(() => getStep("ffmpeg-compose")!.input.strict().parse(build())).not.toThrow();
  });

  it("changes the picture every two beats from the first bar by default", () => {
    expect(beatGrid(song(), "every 2 beats").slice(0, 4)).toEqual([0.25, 1.25, 2.25, 3.25]);
    expect(beatGrid(song(), "every beat").slice(0, 3)).toEqual([0.25, 0.75, 1.25]);
    expect(beatGrid(song(), "every bar").slice(0, 3)).toEqual([0.25, 2.25, 4.25]);
    expect(beatGrid(song(), "every 2 bars").slice(0, 3)).toEqual([0.25, 4.25, 8.25]);
  });

  it("cuts with the music's energy: every beat when loud, once a bar when quiet", () => {
    // Bars 0-1 quiet (-12 dB), 2-3 middle (-5), 4 and on loud (0): a bar every 2 s.
    const found = song();
    const level = (time: number) => (time < 4.25 ? -12 : time < 8.25 ? -5 : 0);
    const loud = { ...found, loudness: found.beats.map(level) };
    expect(barEnergy(loud)?.slice(0, 6)).toEqual([
      "quiet",
      "quiet",
      "middle",
      "middle",
      "loud",
      "loud",
    ]);
    expect(beatGrid(loud, "with the music's energy").slice(0, 9)).toEqual([
      0.25, 2.25, 4.25, 5.25, 6.25, 7.25, 8.25, 8.75, 9.25,
    ]);
    // From a later start it still judges each bar against the whole song.
    expect(beatGrid(loud, "with the music's energy", 8)[0]).toBe(8.25);
  });

  it("cuts every two beats with the energy choice when loudness is missing or flat", () => {
    const flat = { ...song(), loudness: song().beats.map((_, i) => (i % 2 ? -1 : -2)) };
    expect(barEnergy(flat)?.every((bar) => bar === "middle")).toBe(true);
    for (const found of [song(), flat]) {
      expect(beatGrid(found, "with the music's energy").slice(0, 4)).toEqual(
        beatGrid(found, "every 2 beats").slice(0, 4),
      );
    }
  });

  it("starts on a bar, not on an upbeat, when two beats at a time", () => {
    // The music starts on an upbeat: the first bar is the third beat.
    const found = { ...song(), downbeats: song().beats.filter((_, i) => i % 4 === 2) };
    expect(beatGrid(found, "every 2 beats")[0]).toBe(1.25);
  });

  it("skips to the first beat after the start that is set", () => {
    expect(beatGrid(song(), "every bar", 5)[0]).toBe(6.25);
    expect(beatGrid(song(), "every beat", 5)[0]).toBe(5.25);
  });

  it("counts bars as every fourth beat when none were found", () => {
    expect(beatGrid({ ...song(), downbeats: [] }, "every bar").slice(0, 2)).toEqual([0.25, 2.25]);
  });

  it("cuts in whole frames from the song's start so the cuts never drift", () => {
    // 0.4 s beats at 30 frames a second: 12 frames each, but 0.41 s rounds unevenly.
    const grid = Array.from({ length: 40 }, (_, i) => 1 + i * 0.41);
    const cuts = beatCuts({ grid, songLength: 30, length: 10 });
    expect(cuts.start).toBe(1);
    let frame = 0;
    for (const [index, piece] of cuts.pieces.entries()) {
      frame += piece;
      // Every cut is within half a frame of its beat, however many come before it.
      expect(Math.abs(frame / 30 - (index + 1) * 0.41)).toBeLessThanOrEqual(0.5 / 30 + 1e-9);
    }
    expect(cuts.frames / 30).toBeLessThanOrEqual(10);
  });

  it("ends on the last cut within the length and before the song ends", () => {
    expect(
      beatCuts({ grid: beatGrid(song(), "every 2 beats"), songLength: 20, length: 30 }).frames,
    ).toBe(19 * 30);
    expect(
      beatCuts({ grid: beatGrid(song(), "every bar"), songLength: 20, length: 7 }).frames,
    ).toBe(6 * 30);
  });

  it("takes the clips in turn, each carrying on where it left off", () => {
    const request = build({ length: 6 });
    const trims = request.filters
      .map((item) => item.filter)
      .filter((f) => f.includes("trim=start_frame"));
    expect(trims).toEqual([
      "[c0x0]trim=start_frame=0:end_frame=30,setpts=PTS-STARTPTS[p0]",
      "[c1x0]trim=start_frame=0:end_frame=30,setpts=PTS-STARTPTS[p1]",
      "[c2x0]trim=start_frame=0:end_frame=30,setpts=PTS-STARTPTS[p2]",
      "[c0x1]trim=start_frame=30:end_frame=60,setpts=PTS-STARTPTS[p3]",
      "[c1x1]trim=start_frame=30:end_frame=60,setpts=PTS-STARTPTS[p4]",
      "[c2x1]trim=start_frame=30:end_frame=60,setpts=PTS-STARTPTS[p5]",
    ]);
  });

  it("mixes the clips up when asked, the same way every time", () => {
    const listed = (request: ComposeRequest) =>
      request.inputs.slice(0, -1).map((input) => input.file_url);
    expect(listed(build())).toEqual([at("red.mp4"), at("green.mp4"), at("blue.png")]);
    expect(listed(build({ order: "mixed up" }))).toEqual([
      at("red.mp4"),
      at("blue.png"),
      at("green.mp4"),
    ]);
    expect(listed(build({ order: "mixed up" }))).toEqual(listed(build({ order: "mixed up" })));
  });

  it("never plays two shots back to back that sit next to each other in the list", () => {
    for (let count = 1; count <= 30; count++) {
      const order = mixedOrder(count);
      // Every clip once.
      expect([...order].sort((a, b) => a - b)).toEqual([...Array(count).keys()]);
      if (count < 5) continue;
      // Turns run round the list, so the last clip is followed by the first again.
      for (let index = 0; index < count; index++) {
        const gap = Math.abs(order[index] - order[(index + 1) % count]);
        expect(Math.min(gap, count - gap)).toBeGreaterThanOrEqual(2);
      }
    }
    // 28 shots: each one is followed by one at least ten shots away.
    const order = mixedOrder(28);
    for (let index = 1; index < 28; index++) {
      const gap = Math.abs(order[index] - order[index - 1]);
      expect(Math.min(gap, 28 - gap)).toBeGreaterThanOrEqual(10);
    }
  });

  it("loops clips and holds pictures, and starts the music on the first cut", () => {
    const request = build({ length: 6 });
    expect(request.inputs.map((input) => input.options)).toEqual([
      [{ option: "-stream_loop", argument: -1 }],
      [{ option: "-stream_loop", argument: -1 }],
      [
        { option: "-loop", argument: 1 },
        { option: "-framerate", argument: 30 },
      ],
      undefined,
    ]);
    const sound = request.filters.at(-1)!.filter;
    expect(sound).toContain("[3:a]atrim=start=0.25:duration=6,");
    expect(sound).toContain("afade=t=out:st=5.4:d=0.6");
    expect(request.outputs[0].options).toContainEqual({ option: "-t", argument: "6" });
    // Without a set rate the toolkit's FFmpeg 7 writes 25 frames a second, off the cuts.
    expect(request.outputs[0].options).toContainEqual({ option: "-r", argument: 30 });
  });

  it("fills the chosen shape", () => {
    expect(build({ shape: "wide" }).filters[0].filter).toContain(
      "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080",
    );
  });

  it("tells a picture from a video by its file ending", () => {
    expect(isPicture("https://x.example/a/photo.JPG?sig=1")).toBe(true);
    expect(isPicture("https://x.example/a/still.webp")).toBe(true);
    expect(isPicture("https://x.example/a/clip.mp4")).toBe(false);
  });

  it("says plainly when the beat could not be read or is not steady", () => {
    expect(() => build({}, { music_url: { duration: 20 } })).toThrow(StepSetupError);
    expect(() => build({}, { music_url: { duration: 20 } })).toThrow(/Update your toolkit/);
    expect(() =>
      build({}, { music_url: { duration: 20, beats: { ...song(), steadiness: 0.2 } } }),
    ).toThrow(/no steady beat/);
    expect(() => build({ start_at: 30 })).toThrow(/Start earlier/);
    expect(() => build({ cut_every: "every 2 bars", length: 3 })).toThrow(/before the second cut/);
  });
});

describe("reading the beat from the toolkit", () => {
  it("reads the toolkit's answer, dropping bad times", () => {
    expect(
      readBeats({ tempo: 120, steadiness: 0.8, beats: [1, 0.5, "x", -1], downbeats: [0.5] }),
    ).toEqual({ tempo: 120, steadiness: 0.8, beats: [0.5, 1], downbeats: [0.5] });
    expect(readBeats({ tempo: null, beats: [] })).toBeUndefined();
    expect(readBeats(null)).toBeUndefined();
  });

  it("keeps each beat's loudness with its beat, and drops it when it does not line up", () => {
    expect(
      readBeats({ tempo: 120, beats: [1, 0.5], downbeats: [0.5], loudness: [-3, 0] })?.loudness,
    ).toEqual([0, -3]);
    expect(
      readBeats({ tempo: 120, beats: [0.5, 1], downbeats: [], loudness: [0] })?.loudness,
    ).toBeUndefined();
    expect(
      readBeats({ tempo: 120, beats: [0.5, 1, "x"], downbeats: [], loudness: [0, -1, -2] })
        ?.loudness,
    ).toBeUndefined();
  });

  it("asks for the beats after the length, only for steps that cut on them", async () => {
    const asked: { path: string; body: unknown }[] = [];
    const fetch = (async (address: string, init: RequestInit) => {
      const where = new URL(address).pathname;
      asked.push({ path: where, body: JSON.parse(String(init.body)) });
      const response =
        where === "/v1/media/metadata"
          ? { duration: 20, has_audio: true, has_video: false }
          : where === "/v1/audio/beats"
            ? { tempo: 120, steadiness: 0.9, beats: song().beats, downbeats: song().downbeats }
            : { outputs: [{ file_url: "https://files.example.com/out.mp4" }] };
      return new Response(JSON.stringify({ code: 200, response }));
    }) as typeof globalThis.fetch;
    const connection = { baseUrl: "https://toolkit.example.com", apiKey: "k" };
    const step = getStep(BEAT_CUT_STEP)!;
    const facts = await readFacts(connection, step, { music_url: at("song.wav") }, { fetch });
    expect(asked.map((one) => one.path)).toEqual(["/v1/media/metadata", "/v1/audio/beats"]);
    expect(asked[1].body).toEqual({ media_url: at("song.wav") });
    expect(facts.music_url?.beats?.tempo).toBe(120);

    // The whole call: metadata, beats, then the compose request cut on them.
    asked.length = 0;
    await callStep(
      connection,
      step,
      { video_urls: [{ video_url: at("red.mp4") }], music_url: at("song.wav"), length: 6 },
      { fetch },
    );
    expect(asked.map((one) => one.path)).toEqual([
      "/v1/media/metadata",
      "/v1/audio/beats",
      "/v1/ffmpeg/compose",
    ]);

    asked.length = 0;
    await readFacts(
      connection,
      getStep("recipe-slideshow")!,
      { audio_url: at("song.wav") },
      { fetch },
    );
    expect(asked.map((one) => one.path)).toEqual(["/v1/media/metadata"]);
  });

  it("leaves the beat out when the toolkit has no beat finder yet", async () => {
    const fetch = (async (address: string) =>
      address.endsWith("/v1/audio/beats")
        ? new Response("Not found", { status: 404 })
        : new Response(
            JSON.stringify({ response: { duration: 20, has_audio: true } }),
          )) as typeof globalThis.fetch;
    const facts = await readFacts(
      { baseUrl: "https://toolkit.example.com", apiKey: "k" },
      getStep(BEAT_CUT_STEP)!,
      { music_url: at("song.wav") },
      { fetch },
    );
    expect(facts.music_url).toEqual({ duration: 20, hasAudio: true });
  });

  it("is a step of its own too, matching the toolkit's request", () => {
    const step = getStep("audio-beats")!;
    expect(step.endpoint).toBe("/v1/audio/beats");
    expect(step.output).toBe("json");
    expect(() => step.input.parse({ media_url: at("song.wav"), beats_per_bar: 3 })).not.toThrow();
    expect(() => step.input.parse({ media_url: at("song.wav"), beats_per_bar: 5 })).toThrow();
  });
});
