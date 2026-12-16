import { describe, expect, it } from "vitest";
import {
  MOTION_PRESETS,
  NO_MOTION_SETUP,
  motionBeatsFromPicks,
  motionPicksFrom,
  motionPlanSettings,
  motionRequest,
  motionSetupFor,
  pieceInfo,
  placedFrom,
  planMotionByRules,
  tidyMotionSetup,
  tidyTitleDesigns,
  tidySoundSet,
  nothingToDrawNote,
} from "../src";
import { say, setup } from "./motion-helpers";

describe("the toolkit request", () => {
  it("carries the plan, the look, the brand colour and font, and the sound level", () => {
    const request = motionRequest(
      "https://files.example.com/a.mp4",
      {
        pieces: [
          { type: "stat", start: 2, duration: 3, title: "40%", subtitle: "growth", sound: null },
        ],
        sounds: [{ sound: "riser", at: 5 }],
      },
      setup({}, { look: "neon", sound: "light" }),
      { color: "#FF2A6D", font: "Archivo Black" },
    );
    expect(request).toEqual({
      video_url: "https://files.example.com/a.mp4",
      pieces: [
        { type: "stat", start: 2, duration: 3, title: "40%", subtitle: "growth", sound: null },
      ],
      sounds: [{ sound: "riser", at: 5 }],
      style: { look: "neon", accent: "#FF2A6D", font: "Archivo Black" },
      sound_volume: 0.55,
      piece_sounds: true,
    });
  });

  it("sends a titles kit's design on lower thirds, titles and chapters only", () => {
    const request = motionRequest(
      "u",
      {
        pieces: [
          { type: "lower_third", start: 1, duration: 4, title: "Ana", subtitle: "Host" },
          { type: "title", start: 6, duration: 2.8, title: "Why" },
          { type: "stat", start: 9, duration: 3, title: "40%" },
        ],
        sounds: [],
      },
      setup({}, { designs: { lower_third: "pill", title: "frame" } }),
      {},
    );
    const pieces = request.pieces as { type: string; design?: string }[];
    expect(pieces.map((piece) => piece.design)).toEqual(["pill", "frame", undefined]);
  });

  it("keeps only designs a piece type has, and keeps them when a step picks another preset", () => {
    expect(tidyTitleDesigns({ lower_third: "band", title: "box", chapter: "nope" })).toEqual({
      title: "box",
    });
    expect(tidyTitleDesigns("box")).toBeUndefined();
    const other = MOTION_PRESETS.find((preset) => preset.id !== NO_MOTION_SETUP.preset)!;
    const team = setup({}, { designs: { chapter: "corner" } });
    expect(motionSetupFor(team, other.id).style.designs).toEqual({ chapter: "corner" });
    const tidy = tidyMotionSetup({
      ...team,
      style: { ...team.style, designs: { chapter: "x" } as never },
    });
    expect(tidy.ok && tidy.setup.style.designs).toBeFalsy();
  });

  it("plays a sound kit's sounds in place of the usual ones, on pieces and on their own", () => {
    const request = motionRequest(
      "u",
      {
        pieces: [
          { type: "lower_third", start: 1, duration: 4, title: "Ana" },
          { type: "title", start: 6, duration: 2.8, title: "Why", sound: "riser" },
          { type: "stat", start: 9, duration: 3, title: "40%", sound: null },
          { type: "keyword", start: 12, duration: 2, title: "Now" },
        ],
        sounds: [
          { sound: "whoosh", at: 3 },
          { sound: "ding", at: 8 },
        ],
      },
      setup(
        {},
        {
          soundSet: {
            slide: "fast-cloth-swish",
            riser: "cinematic-tension-riser",
            whoosh: "sliding-trailer-whoosh",
          },
        },
      ),
      {},
    );
    const pieces = request.pieces as { type: string; sound?: string | null }[];
    expect(pieces.map((piece) => piece.sound)).toEqual([
      "fast-cloth-swish",
      "cinematic-tension-riser",
      null,
      undefined,
    ]);
    expect(request.sounds).toEqual([
      { sound: "sliding-trailer-whoosh", at: 3 },
      { sound: "ding", at: 8 },
    ]);
    const quiet = motionRequest(
      "u",
      { pieces: [{ type: "lower_third", start: 1, duration: 4 }], sounds: [] },
      setup({}, { soundSet: { slide: "fast-cloth-swish" } }),
      {},
      { pieceSounds: false },
    );
    expect((quiet.pieces as { sound?: string }[])[0].sound).toBeUndefined();
  });

  it("keeps only swaps from the usual sounds to sounds the toolkit has", () => {
    expect(
      tidySoundSet({ whoosh: "punch-swish", pop: "airhorn", boing: "pop", ding: "ding" }),
    ).toEqual({
      whoosh: "punch-swish",
    });
    expect(tidySoundSet(null)).toBeUndefined();
    const team = setup({}, { soundSet: { pop: "short-pop" } });
    const other = MOTION_PRESETS.find((preset) => preset.id !== NO_MOTION_SETUP.preset)!;
    expect(motionSetupFor(team, other.id).style.soundSet).toEqual({ pop: "short-pop" });
  });

  it("drops a brand colour or font the toolkit would refuse", () => {
    const request = motionRequest("u", { pieces: [], sounds: [] }, setup(), {
      color: "red",
      font: "x;}",
    });
    expect(request.style).toEqual({ look: NO_MOTION_SETUP.style.look });
  });

  it("records what was placed for later steps", () => {
    expect(
      placedFrom("u", { pieces: [{ type: "title", start: 1, duration: 2.8 }], sounds: [] }),
    ).toEqual({ source: "u", items: [{ start: 1, end: 3.8, kind: "title" }] });
  });

  it("makes a title from a file name", () => {
    expect(pieceInfo("follow").place).toBe("bottom");
  });
});

describe("the Plan Motion Graphics step", () => {
  const words = [
    ...say("Welcome back to the show."),
    ...say("We grew revenue 40 percent in six months.", 3),
    ...say("Consistency beats talent every single time.", 8),
    ...say("Now let us talk about hiring.", 14),
  ];
  const all = setup(
    {},
    { busy: "medium", pieces: ["keyword", "stat", "quote", "transition", "title"] },
  );

  it("asks for the pieces the style uses, as often as it is busy", () => {
    const settings = motionPlanSettings(all, 60, { lookFor: " the numbers " });
    expect(settings).toMatchObject({
      count: 5,
      gap: 12,
      pieces: ["keyword", "stat", "quote", "transition"],
      sounds: true,
      lookFor: "the numbers",
    });
    expect(motionPlanSettings(all, 60, {}, "off").sounds).toBe(false);
  });

  it("keeps only well-formed beats from the answer", () => {
    expect(
      motionPicksFrom({
        beats: [
          { quote: "We grew revenue", piece: "stat", text: "40%", subtitle: "revenue growth" },
          { piece: "keyword", text: "no quote" },
          "not a beat",
        ],
      }),
    ).toEqual([
      {
        quote: "We grew revenue",
        piece: "stat",
        text: "40%",
        subtitle: "revenue growth",
        sound: "",
      },
    ]);
    expect(motionPicksFrom({ moments: [] })).toEqual([]);
  });

  it("places each beat where its quote is said and drops the rest", () => {
    const settings = motionPlanSettings(all, 20, {});
    const { beats, dropped } = motionBeatsFromPicks(
      words,
      [
        { quote: "Now let us talk", piece: "transition", text: "", subtitle: "", sound: "" },
        {
          quote: "We grew revenue 40 percent",
          piece: "stat",
          text: "40%",
          subtitle: "revenue growth",
          sound: "ding",
        },
        {
          quote: "Consistency beats talent every single time.",
          piece: "quote",
          text: "",
          subtitle: "",
          sound: "none",
        },
        { quote: "never said", piece: "keyword", text: "Growth", subtitle: "", sound: "" },
        // Not one of this style's pieces.
        { quote: "Welcome back", piece: "follow", text: "@x", subtitle: "", sound: "" },
        // Says what was not said, which this style does not allow.
        { quote: "Welcome back", piece: "keyword", text: "Hello", subtitle: "", sound: "" },
      ],
      settings,
    );
    expect(dropped).toBe(1);
    expect(beats).toEqual([
      {
        type: "stat",
        start: 3,
        duration: 3,
        title: "40%",
        subtitle: "revenue growth",
        sound: "ding",
      },
      {
        type: "quote",
        start: 8,
        duration: 4.5,
        title: "Consistency beats talent every single time.",
        sound: null,
      },
      { type: "transition", start: 13.65, duration: 0.7 },
    ]);
  });

  it("lets a keyword say what was not said when the style allows it", () => {
    const pick = {
      quote: "Welcome back",
      piece: "keyword",
      text: "Hello",
      subtitle: "",
      sound: "pop",
    };
    const allowed = motionBeatsFromPicks(words, [pick], { pieces: ["keyword"], showsUnsaid: true });
    expect(allowed.beats).toEqual([
      { type: "keyword", start: 0, duration: 1.2, title: "Hello", sound: "pop" },
    ]);
  });

  it("draws the plan's beats in place of the numbers found by rules", () => {
    const plan = planMotionByRules({
      words,
      duration: 20,
      setup: setup({}, { pieces: ["keyword", "stat"], opening: "none", ending: "none" }),
      beats: [{ type: "keyword", start: 8, duration: 1.2, title: "Consistency" }],
    });
    expect(plan.pieces).toEqual([
      { type: "keyword", start: 8, duration: 1.2, title: "Consistency" },
    ]);
  });
});

describe("nothingToDrawNote", () => {
  const setup = {
    ...NO_MOTION_SETUP,
    style: { ...NO_MOTION_SETUP.style, pieces: ["lower_third" as const], ending: "none" as const },
  };

  it("names the missing speaker name when the name card has nothing to show", () => {
    expect(nothingToDrawNote("motion", setup)).toBe(
      "Nothing to draw on the video, so it went on unchanged. Add a speaker name in Settings, under Motion, for the name and follow cards to show.",
    );
  });

  it("says only that the videos went on when nothing is missing", () => {
    expect(nothingToDrawNote("motion", { ...setup, hostName: "Ana" }, 2)).toBe(
      "Nothing to draw on the videos, so they went on unchanged.",
    );
  });

  it("says so plainly for sound effects", () => {
    expect(nothingToDrawNote("sound-effects", setup)).toBe(
      "No sound effect fit the video, so it went on unchanged.",
    );
  });
});
