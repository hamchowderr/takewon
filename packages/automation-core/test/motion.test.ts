import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRESET,
  MOTION_EXTRA_PIECES,
  MOTION_PIECES,
  MOTION_PIECE_TYPES,
  MOTION_PRESETS,
  MOTION_SOUNDS,
  PRESET_GROUPS,
  getPreset,
  motionRequest,
  motionSetupFor,
  motionSetupText,
  planMotionByRules,
  planSoundsByRules,
  spokenNumbers,
  tidyMotionSetup,
} from "../src";
import { say, setup } from "./motion-helpers";

describe("pieces and presets", () => {
  it("lists every piece the toolkit draws, each with a sound it has", () => {
    expect([...MOTION_PIECES, ...MOTION_EXTRA_PIECES].map((piece) => piece.type)).toEqual([
      ...MOTION_PIECE_TYPES,
    ]);
    // A sound wave sits under speech, so it has no sound of its own.
    for (const piece of MOTION_EXTRA_PIECES) {
      if (piece.type === "waveform") expect(piece.sound).toBeNull();
      else expect(MOTION_SOUNDS).toContain(piece.sound);
    }
    for (const piece of MOTION_PIECES) expect(MOTION_SOUNDS).toContain(piece.sound);
  });

  it("has the 18 presets from the doc, each named once and grouped", () => {
    expect(MOTION_PRESETS).toHaveLength(18);
    expect(new Set(MOTION_PRESETS.map((one) => one.id)).size).toBe(18);
    expect(new Set(MOTION_PRESETS.map((one) => one.name)).size).toBe(18);
    for (const one of MOTION_PRESETS) {
      expect(PRESET_GROUPS).toContain(one.group);
      expect(one.style.pieces.length).toBeGreaterThan(0);
      for (const type of one.style.pieces) expect(MOTION_PIECE_TYPES).toContain(type);
    }
    expect(getPreset(DEFAULT_PRESET)?.name).toBe("Clean Talking Head");
    expect(MOTION_PRESETS.map((one) => one.name)).toContain("Bold Hook");
  });

  it("names presets in Title Case without real people's names", () => {
    for (const one of MOTION_PRESETS) {
      for (const word of one.name.split(/[ -]/)) expect(word[0]).toBe(word[0].toUpperCase());
      expect(one.name).not.toMatch(/Hormozi|MrBeast|Vox|Abdaal|Gadzhi|Tom Scott/);
    }
  });
});

describe("the team's Motion settings", () => {
  it("starts from the picked preset and keeps only known choices", () => {
    const result = tidyMotionSetup({
      preset: "bold-hook",
      style: {
        look: "neon",
        busy: "nope" as never,
        pieces: ["stat", "stat", "explosion" as never],
      },
      handle: " otakusolutions ",
      hostName: "  Ana ",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.setup.style.look).toBe("neon");
    expect(result.setup.style.busy).toBe("busy");
    expect(result.setup.style.pieces).toEqual(["stat"]);
    expect(result.setup.handle).toBe("@otakusolutions");
    expect(result.setup.hostName).toBe("Ana");
  });

  it("refuses an unknown preset and words that are too long", () => {
    expect(tidyMotionSetup({ preset: "nope" })).toEqual({
      ok: false,
      message: "Pick one of the preset styles.",
    });
    const long = tidyMotionSetup({ preset: "bold-hook", hostName: "x".repeat(61) });
    expect(long.ok).toBe(false);
  });

  it("lets a step use another preset's style, keeping the team's names", () => {
    const team = setup({ hostName: "Ana", handle: "@ana" });
    expect(motionSetupFor(team, "team")).toBe(team);
    const other = motionSetupFor(team, "hype");
    expect(other.style).toEqual(getPreset("hype")!.style);
    expect(other.hostName).toBe("Ana");
  });

  it("describes the setup in plain words for the agent", () => {
    const text = motionSetupText(
      setup({ hostName: "Ana", hostRole: "Host", handle: "@ana", notes: "Never use emojis" }),
    );
    expect(text).toContain("Clean Talking Head");
    expect(text).toContain("Usual speaker: Ana, Host.");
    expect(text).toContain("@ana");
    expect(text).toContain("Never use emojis");
  });
});

describe("numbers that are said", () => {
  it("finds figures with what they count, joining units", () => {
    const words = say("We grew 40 percent in 6 months and made $12,000 last year in 2024.");
    expect(spokenNumbers(words)).toEqual([
      { at: words[2].start, figure: "40%", label: "in 6 months" },
      { at: words[9].start, figure: "$12,000", label: "last year" },
    ]);
  });

  it("skips small counting numbers and years", () => {
    expect(spokenNumbers(say("I have 3 tips from 2019 for you"))).toEqual([]);
    expect(spokenNumbers(say("that is 3 million views"))).toEqual([
      expect.objectContaining({ figure: "3 million", label: "views" }),
    ]);
  });

  it("joins per cent, stops a label at a year or a stop word, and drops a trailing word", () => {
    expect(spokenNumbers(say("up 15 per cent since 2020"))).toEqual([
      expect.objectContaining({ figure: "15%", label: "since" }),
    ]);
    expect(spokenNumbers(say("we sold 250 copies and then more"))).toEqual([
      expect.objectContaining({ figure: "250", label: "copies" }),
    ]);
    expect(spokenNumbers(say("we hit 500 members in"))).toEqual([
      expect.objectContaining({ figure: "500", label: "members" }),
    ]);
    expect(spokenNumbers(say("a 2x faster edit"))).toEqual([
      expect.objectContaining({ figure: "2x", label: "faster edit" }),
    ]);
  });

  it("places what an AI plan gave in place of the numbers it found", () => {
    const plan = planMotionByRules({
      words: say("we grew 40 percent faster"),
      duration: 30,
      setup: setup({}, { pieces: ["stat", "keyword"] }),
      beats: [{ type: "keyword", start: 3, duration: 1.5, title: "Grow" }],
    });
    expect(plan.pieces).toEqual([{ type: "keyword", start: 3, duration: 1.5, title: "Grow" }]);
  });
});

describe("placing pieces by rules", () => {
  const words = say(
    "Hi I'm Ana and today we grew 40 percent faster than last year with our team",
    1,
  );

  it("opens with a title, names the speaker, shows numbers and ends with the follow card", () => {
    const plan = planMotionByRules({
      words,
      duration: 30,
      setup: setup(
        { hostName: "Ana", hostRole: "Host", handle: "@ana" },
        { pieces: ["title", "lower_third", "stat", "follow"], opening: "title", ending: "follow" },
      ),
      title: "Growing Fast",
    });
    expect(plan.pieces.map((piece) => piece.type)).toEqual([
      "title",
      "lower_third",
      "stat",
      "follow",
    ]);
    const [title, name, stat, follow] = plan.pieces;
    expect(title).toMatchObject({ start: 0.2, title: "Growing Fast" });
    // The title sits in the middle, the name at the bottom: both can show at once.
    expect(name).toMatchObject({ start: 1.5, title: "Ana", subtitle: "Host" });
    expect(stat).toMatchObject({ title: "40%", subtitle: "faster than last year" });
    expect(follow.start + follow.duration).toBeCloseTo(29.7);
    expect(follow).toMatchObject({ title: "@ana", subtitle: "Follow for more" });
  });

  it("never puts two pieces in one place at once and keeps the style's gap", () => {
    const many = say(Array.from({ length: 30 }, (_, i) => `we made ${100 + i} sales`).join(" "));
    const plan = planMotionByRules({
      words: many,
      duration: 60,
      setup: setup({}, { pieces: ["stat"], busy: "medium" }),
    });
    const stats = plan.pieces.filter((piece) => piece.type === "stat");
    expect(stats.length).toBeGreaterThan(1);
    for (let i = 1; i < stats.length; i++) {
      expect(stats[i].start - stats[i - 1].start).toBeGreaterThanOrEqual(12);
    }
  });

  it("leaves out what is switched off or has nothing to show", () => {
    const plan = planMotionByRules({
      words,
      duration: 30,
      setup: setup(
        { hostName: "", handle: "" },
        { pieces: ["lower_third", "follow", "title"], opening: "title" },
      ),
    });
    expect(plan.pieces).toEqual([]);
  });

  it("puts a card at each chapter after the first, or a transition when cards are off", () => {
    const chapters = [
      { start: 0, title: "Intro", bullets: [] },
      { start: 12, title: "The plan", bullets: [] },
    ];
    const cards = planMotionByRules({
      words,
      duration: 30,
      chapters,
      setup: setup({}, { pieces: ["chapter"] }),
    });
    expect(cards.pieces).toEqual([
      { type: "chapter", start: 12, duration: 2.4, title: "The plan" },
    ]);
    const wipes = planMotionByRules({
      words,
      duration: 30,
      chapters,
      setup: setup({}, { pieces: ["transition"] }),
    });
    expect(wipes.pieces).toEqual([{ type: "transition", start: 11.65, duration: 0.7 }]);
  });

  it("uses the logo to open or end when the style says so", () => {
    const plan = planMotionByRules({
      words,
      duration: 20,
      setup: setup({}, { pieces: [], opening: "logo", ending: "logo" }),
      logo: "https://example.com/logo.png",
    });
    expect(plan.pieces.map((piece) => [piece.type, piece.start])).toEqual([
      ["logo", 0.2],
      ["logo", 16.7],
    ]);
  });

  it("opens on a short logo sting at once, and keeps the sting off the ending logo", () => {
    const team = setup(
      {},
      { pieces: [], opening: "logo", ending: "logo", designs: { logo: "sting" } },
    );
    const plan = planMotionByRules({
      words,
      duration: 20,
      setup: team,
      logo: "https://example.com/logo.png",
    });
    expect(plan.pieces.map((piece) => [piece.start, piece.duration])).toEqual([
      [0, 2.2],
      [16.7, 3],
    ]);
    const request = motionRequest("u", plan, team, {});
    expect((request.pieces as { design?: string }[]).map((piece) => piece.design)).toEqual([
      "sting",
      undefined,
    ]);
  });

  it("keeps a short video's pieces inside it", () => {
    const plan = planMotionByRules({
      words: say("Hello", 0.2),
      duration: 3,
      setup: setup({ hostName: "Ana" }, { pieces: ["lower_third"] }),
    });
    for (const piece of plan.pieces) expect(piece.start + piece.duration).toBeLessThanOrEqual(3);
  });
});

describe("sound effects by rules", () => {
  it("hits at the start, whooshes at chapters, pops on numbers and dings at the end", () => {
    const words = say("So we made 500 sales and then 900 more", 0.5);
    const sounds = planSoundsByRules({
      words,
      duration: 40,
      level: "heavy",
      chapters: [
        { start: 0, title: "A", bullets: [] },
        { start: 20, title: "B", bullets: [] },
      ],
    });
    expect(sounds.map((one) => one.sound)).toEqual(["impact", "pop", "pop", "whoosh", "ding"]);
    expect(sounds.at(-1)!.at).toBe(38.8);
  });

  it("is sparser when light", () => {
    const words = say("we made 500 sales and then 900 more and 700 again", 0.5);
    const heavy = planSoundsByRules({ words, duration: 30, level: "heavy" }).filter(
      (s) => s.sound === "pop",
    );
    const light = planSoundsByRules({ words, duration: 30, level: "light" }).filter(
      (s) => s.sound === "pop",
    );
    expect(light.length).toBeLessThan(heavy.length);
  });
});
