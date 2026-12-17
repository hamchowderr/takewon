import { describe, expect, it } from "vitest";
import {
  crowdedStretches,
  crowdedWords,
  keepReadable,
  momentSettings,
  mostlyCrowded,
  screenMapFrom,
} from "../src";

// Frames every 2 s: 0-4 s slide, 6-14 s busy slide, 16-18 s camera, 20 s busy, 22-26 s slide.
const MAP = { every: 2, kinds: "sssbbbbbccbsss" };

describe("screenMapFrom", () => {
  it("reads the toolkit's answer as one letter a frame", () => {
    const answer = {
      every: 2,
      frames: [
        { time: 0, kind: "camera" },
        { time: 2, kind: "slide" },
        { time: 4, kind: "busy_slide" },
      ],
    };
    expect(screenMapFrom(answer)).toEqual({ every: 2, kinds: "csb" });
  });

  it("is null for an answer that is not a map", () => {
    expect(screenMapFrom(null)).toBeNull();
    expect(screenMapFrom({ every: 0, frames: [] })).toBeNull();
    expect(screenMapFrom({ every: 2, frames: [] })).toBeNull();
    expect(screenMapFrom({ frames: [{ kind: "slide" }] })).toBeNull();
  });
});

describe("crowdedStretches", () => {
  it("joins busy frames into stretches, each frame counting a frame's time around it", () => {
    expect(crowdedStretches(MAP)).toEqual([
      { start: 5, end: 15 },
      { start: 19, end: 21 },
    ]);
  });

  it("joins stretches a frame apart", () => {
    expect(crowdedStretches({ every: 2, kinds: "bsb" })).toEqual([{ start: 0, end: 5 }]);
  });
});

describe("mostlyCrowded", () => {
  it("is true when half the frames in the span or more are busy", () => {
    expect(mostlyCrowded(MAP, { start: 6, end: 14 })).toBe(true);
    expect(mostlyCrowded(MAP, { start: 0, end: 10 })).toBe(true);
    expect(mostlyCrowded(MAP, { start: 0, end: 7 })).toBe(false);
    expect(mostlyCrowded(MAP, { start: 16, end: 26 })).toBe(false);
  });

  it("is false past the end of the map", () => {
    expect(mostlyCrowded(MAP, { start: 100, end: 120 })).toBe(false);
  });
});

describe("keepReadable", () => {
  const moments = [
    { start: 6, end: 14, title: "busy" },
    { start: 0, end: 4, title: "opening" },
    { start: 16, end: 18, title: "camera" },
    { start: 22, end: 26, title: "end" },
  ];

  it("keeps the best moments that can be read, in order, and counts those left out", () => {
    const { kept, crowded } = keepReadable(moments, MAP, 2);
    expect(kept.map((moment) => moment.title)).toEqual(["opening", "camera"]);
    expect(crowded).toBe(1);
  });

  it("keeps the best ones without a map", () => {
    expect(keepReadable(moments, null, 2)).toEqual({ kept: moments.slice(0, 2), crowded: 0 });
  });
});

describe("skipping crowded slides", () => {
  it("is off unless switched on", () => {
    expect(momentSettings({ platform: "Instagram Reels" }).skipCrowded).toBe(false);
    expect(momentSettings({ platform: "Instagram Reels", skipCrowded: true }).skipCrowded).toBe(
      true,
    );
  });

  it("says how many moments it left out", () => {
    expect(crowdedWords(0)).toBeNull();
    expect(crowdedWords(1)).toBe(
      "1 moment was left out: on slides too crowded to read on a phone.",
    );
    expect(crowdedWords(3)).toMatch(/^3 moments were left out/);
  });
});
