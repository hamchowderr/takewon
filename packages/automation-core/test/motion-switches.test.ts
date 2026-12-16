import { describe, expect, it } from "vitest";
import {
  motionRequest,
  motionStepSettings,
  withStepEffects,
  SPEAKER_EFFECTS,
  SPEAKER_EFFECT_STYLES,
  placeSpeakerEffects,
  speakerEffectInfo,
  speakerStylesOf,
} from "../src";
import { setup } from "./motion-helpers";

describe("the Add Motion Graphics switches", () => {
  const plan = {
    pieces: [
      { type: "title" as const, start: 0.2, duration: 2.8, title: "Takewon" },
      { type: "keyword" as const, start: 5, duration: 1.2, title: "Wow" },
      { type: "stat" as const, start: 5.5, duration: 3, title: "40%" },
      { type: "stat" as const, start: 9, duration: 3, title: "10x" },
      { type: "follow" as const, start: 20, duration: 4, title: "@me" },
    ],
    sounds: [],
  };

  it("are off unless switched on", () => {
    expect(motionStepSettings({})).toMatchObject({
      behind: false,
      outline: false,
      punchIns: false,
    });
    expect(motionStepSettings({ behind: true, outline: "yes", punchIns: true })).toMatchObject({
      behind: true,
      outline: false,
      punchIns: true,
    });
    expect(withStepEffects(plan, motionStepSettings({}), 30)).toEqual(plan);
  });

  it("put the title and keywords behind the speaker, outlined while they show", () => {
    const changed = withStepEffects(plan, { behind: true, outline: true, punchIns: false }, 30);
    expect(changed.pieces[0]).toEqual({
      type: "big_text",
      start: 0.2,
      duration: 2.8,
      title: "Takewon",
      layer: "behind",
    });
    expect(changed.pieces[1].layer).toBe("behind");
    expect(changed.pieces.slice(2).every((piece) => piece.layer === undefined)).toBe(true);
    expect(changed.outlines).toEqual([
      { start: 0.2, duration: 2.8, style: "sketch" },
      { start: 5, duration: 1.2, style: "sketch" },
    ]);
    expect(changed.zooms).toBeUndefined();
  });

  it("outline the opening when nothing sits behind the speaker", () => {
    const changed = withStepEffects(plan, { behind: false, outline: true, punchIns: false }, 30);
    expect(changed.outlines).toEqual([{ start: 0, duration: 3, style: "sketch" }]);
  });

  it("draw the outline as a sticker and move the camera another way when asked", () => {
    const settings = motionStepSettings({
      outline: true,
      outlineStyle: "sticker",
      punchIns: true,
      punchStyle: "dolly",
    });
    expect(settings).toMatchObject({ outlineStyle: "sticker", punchStyle: "dolly" });
    expect(motionStepSettings({ outlineStyle: "glow", punchStyle: "spin" })).toMatchObject({
      outlineStyle: "sketch",
      punchStyle: "punch",
    });
    const changed = withStepEffects(plan, settings, 9.2);
    expect(changed.outlines).toEqual([{ start: 0, duration: 3, style: "sticker" }]);
    expect(changed.zooms).toEqual([{ start: 5, duration: 1.2, scale: 1.3, style: "dolly" }]);
    const through = withStepEffects(plan, { ...settings, punchStyle: "through" }, 9.2);
    expect(through.zooms).toEqual([{ start: 5, duration: 1.2, scale: 2.4, style: "through" }]);
  });

  it("punch in on keywords and numbers without two punch-ins overlapping", () => {
    const changed = withStepEffects(plan, { behind: false, outline: false, punchIns: true }, 9.2);
    // 5.5 starts inside the punch-in at 5; 9 has too little video left after it.
    expect(changed.zooms).toEqual([{ start: 5, duration: 1.2, scale: 1.2 }]);
  });

  it("send the new fields to the toolkit", () => {
    const changed = withStepEffects(plan, { behind: true, outline: true, punchIns: true }, 30);
    const request = motionRequest("u", changed, setup(), {});
    const pieces = request.pieces as Record<string, unknown>[];
    expect(pieces[0]).toMatchObject({ type: "big_text", layer: "behind" });
    expect(pieces[3]).not.toHaveProperty("layer");
    expect(request.outlines).toHaveLength(2);
    expect(request.zooms).toEqual([
      { start: 5, duration: 1.2, scale: 1.2 },
      { start: 9, duration: 1.2, scale: 1.2 },
    ]);
    const tick = motionRequest(
      "u",
      {
        pieces: [
          { type: "checklist", start: 1, duration: 4, items: ["a", "b"] },
          { type: "doodle", start: 2, duration: 2, shape: "crown" },
        ],
        sounds: [],
      },
      setup(),
      {},
    );
    expect(tick.pieces).toEqual([
      { type: "checklist", start: 1, duration: 4, items: ["a", "b"] },
      { type: "doodle", start: 2, duration: 2, shape: "crown" },
    ]);
    expect(tick).not.toHaveProperty("outlines");
  });
});

describe("speaker effects", () => {
  const at = (type: "stat" | "quote" | "keyword", start: number) => ({
    type,
    start,
    duration: 2,
    title: "x",
  });

  it("each have our own name, a length and need the speaker cut out", () => {
    expect(SPEAKER_EFFECTS.map((effect) => effect.style)).toEqual([...SPEAKER_EFFECT_STYLES]);
    expect(SPEAKER_EFFECTS.map((effect) => effect.title)).toEqual([
      "Echo Heads",
      "Focus Pull",
      "Lineup",
      "Pane Split",
      "Overlay Silhouette",
    ]);
    for (const effect of SPEAKER_EFFECTS) {
      expect(effect.needsCutout).toBe(true);
      expect(effect.seconds).toBeGreaterThan(0.8);
    }
  });

  it("pick all of them unless some are ticked", () => {
    expect(speakerStylesOf(undefined)).toEqual([...SPEAKER_EFFECT_STYLES]);
    expect(speakerStylesOf([])).toEqual([...SPEAKER_EFFECT_STYLES]);
    expect(speakerStylesOf(["melt"])).toEqual([...SPEAKER_EFFECT_STYLES]);
    expect(speakerStylesOf(["double", "echo"])).toEqual(["echo", "double"]);
    expect(motionStepSettings({}).speakerEffects).toBe(false);
    expect(motionStepSettings({ speakerEffects: "yes" }).speakerEffects).toBe(false);
    expect(motionStepSettings({ speakerEffects: true, speakerStyles: ["focus"] })).toMatchObject({
      speakerEffects: true,
      speakerStyles: ["focus"],
    });
  });

  it("land on numbers and quotes, take turns and stay apart", () => {
    const pieces = [
      at("keyword", 1),
      at("stat", 2),
      at("quote", 6),
      at("stat", 11),
      at("quote", 20),
    ];
    const placed = placeSpeakerEffects(pieces, ["echo", "focus"], 60);
    // 6 is inside the gap after 2; keywords are skipped while there are bigger moments.
    expect(placed.map((fx) => [fx.style, fx.start])).toEqual([
      ["echo", 2],
      ["focus", 11],
      ["echo", 20],
    ]);
    expect(placed[0].duration).toBe(speakerEffectInfo("echo").seconds);
  });

  it("fall back to keywords and stop at the end of the video", () => {
    const placed = placeSpeakerEffects([at("keyword", 1), at("keyword", 9.5)], ["lineup"], 10);
    expect(placed).toEqual([
      { style: "lineup", start: 1, duration: speakerEffectInfo("lineup").seconds },
    ]);
    expect(placeSpeakerEffects([at("stat", 1)], [], 10)).toEqual([]);
    const short = placeSpeakerEffects([at("stat", 8)], ["layers"], 9.5);
    expect(short).toEqual([{ style: "layers", start: 8, duration: 1.5 }]);
  });

  it("are sent to the toolkit only when switched on", () => {
    const plan = { pieces: [at("stat", 2), at("stat", 14)], sounds: [] };
    const off = withStepEffects(plan, { behind: false, outline: false, punchIns: false }, 30);
    expect(off).not.toHaveProperty("speaker");
    const on = withStepEffects(
      plan,
      {
        behind: false,
        outline: false,
        punchIns: false,
        speakerEffects: true,
        speakerStyles: ["focus"],
      },
      30,
    );
    expect(on.speaker).toEqual([
      { style: "focus", start: 2, duration: speakerEffectInfo("focus").seconds },
      { style: "focus", start: 14, duration: speakerEffectInfo("focus").seconds },
    ]);
    const request = motionRequest("u", on, setup(), {});
    expect(request.speaker).toEqual(on.speaker);
    expect(motionRequest("u", off, setup(), {})).not.toHaveProperty("speaker");
  });
});
