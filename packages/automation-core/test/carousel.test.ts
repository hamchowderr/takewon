import { readSlides, slidesText } from "@takewon/step-catalog";
import { describe, expect, it } from "vitest";
import {
  CAROUSEL_DEFAULTS,
  carouselAsk,
  carouselFromPicks,
  carouselNodeSettings,
  carouselPicksFrom,
  carouselShortfall,
  drawnSlide,
  getNodeType,
  savedKind,
  STARTERS,
  type Word,
} from "../src";

/** Words said one after another, a third of a second each. */
function said(text: string): Word[] {
  return text.split(/\s+/).map((word, index) => ({
    text: word,
    start: index / 3,
    end: index / 3 + 0.3,
  }));
}

const WORDS = said(
  "Most people start editing at the wrong end. Cut the first breath, people decide in a second whether to stay. " +
    "Seventy three percent of viewers leave in the first 3 seconds, so 73% never see your point. " +
    "Done is better than perfect. Keep captions on, one idea per slide, and post on time.",
);

const ANSWER = JSON.stringify({
  hook: {
    title: "Three edits that keep people watching",
    said: "Most people start editing at the wrong end.",
  },
  slides: [
    {
      kind: "point",
      title: "Cut the first breath",
      body: "Start on the word.",
      said: "Cut the first breath, people decide in a second",
    },
    {
      kind: "number",
      number: "73%",
      title: "never see your point",
      said: "so 73% never see your point.",
    },
    { kind: "quote", title: "Done is better than perfect.", said: "Done is better than perfect." },
    {
      kind: "list",
      title: "Before you post",
      items: ["Captions on", "One idea a slide"],
      said: "Keep captions on, one idea per slide",
    },
    { kind: "point", title: "Invented", said: "words nobody said at all" },
    {
      kind: "number",
      number: "40%",
      title: "made up",
      said: "Seventy three percent of viewers leave",
    },
    { kind: "quote", title: "Perfect is done.", said: "Done is better than perfect." },
  ],
});

describe("carousel settings", () => {
  it("fills in defaults and keeps numbers in range", () => {
    expect(carouselNodeSettings({})).toEqual(CAROUSEL_DEFAULTS);
    expect(carouselNodeSettings({ count: 99, layout: "nope", size: "1:1" })).toMatchObject({
      count: 12,
      layout: "headline",
      size: "1:1",
    });
    expect(carouselNodeSettings({ count: 1, cta: "" }).count).toBe(3);
    expect(carouselAsk(carouselNodeSettings({ count: 7 }))).toEqual({ slides: 6, lookFor: "" });
    expect(carouselAsk(carouselNodeSettings({ count: 7, cta: "" })).slides).toBe(7);
  });
});

describe("carouselFromPicks", () => {
  const picks = carouselPicksFrom(JSON.parse(ANSWER));

  it("reads the hook first and drops malformed slides", () => {
    expect(picks[0]!.kind).toBe("hook");
    expect(carouselPicksFrom({ slides: [{ title: "no said" }, { said: "x" }] })).toEqual([]);
    expect(carouselPicksFrom(null)).toEqual([]);
  });

  it("keeps only slides that hold up against what was said, then the call to action", () => {
    const settings = carouselNodeSettings({ count: 12, handle: "@anaruiz", name: "Ana Ruiz" });
    const { slides, dropped } = carouselFromPicks(WORDS, picks, settings);
    expect(slides.map((slide) => slide.kind)).toEqual([
      "hook",
      "point",
      "number",
      "quote",
      "list",
      "cta",
    ]);
    // Words never said, a figure that was not said, and a quote reworded.
    expect(dropped).toBe(3);
    expect(slides[0]!.at).toBe(0);
    expect(slides[3]).toMatchObject({ title: "Done is better than perfect.", who: "Ana Ruiz" });
    expect(slides.at(-1)).toEqual({ kind: "cta", title: "Follow for more", body: "@anaruiz" });
    expect(carouselShortfall(slides)).toBeNull();
  });

  it("stops at the number of slides asked for", () => {
    const { slides } = carouselFromPicks(WORDS, picks, carouselNodeSettings({ count: 3 }));
    expect(slides.map((slide) => slide.kind)).toEqual(["hook", "point", "cta"]);
  });

  it("keeps a hook said nearly word for word, placed where most of it was said", () => {
    const [hook, ...rest] = picks;
    const drifted = {
      ...hook!,
      said: "Most people start editing at the wrong end of it, honestly.",
    };
    const { slides } = carouselFromPicks(WORDS, [drifted, ...rest], carouselNodeSettings({}));
    expect(slides[0]).toMatchObject({ kind: "hook", title: hook!.title });
    // "editing at the wrong end" (5 of 10 words) is too little: a point opens instead.
    const loose = { ...hook!, said: "Nobody starts editing at the wrong end, says a friend." };
    const opened = carouselFromPicks(WORDS, [loose, ...rest], carouselNodeSettings({}));
    expect(opened.slides[0]).toMatchObject({ kind: "hook", title: "Cut the first breath" });
  });

  it("opens with the first point that holds up when the hook was not said", () => {
    const made = carouselFromPicks(WORDS, picks.slice(1), carouselNodeSettings({}));
    expect(made.slides.map((slide) => slide.kind)).toEqual([
      "hook",
      "number",
      "quote",
      "list",
      "cta",
    ]);
    expect(made.slides[0]).toMatchObject({
      title: "Cut the first breath",
      body: "Start on the word.",
    });
    expect(carouselShortfall(made.slides)).toBeNull();
  });

  it("makes no carousel when nothing can open it, and says why", () => {
    const noPoint = picks.slice(1).filter((pick) => pick.kind !== "point");
    const made = carouselFromPicks(WORDS, noPoint, carouselNodeSettings({}));
    expect(made.slides[0]!.kind).toBe("number");
    expect(carouselShortfall(made.slides)).toMatch(/No opening slide could be matched/);
    const thin = carouselFromPicks(WORDS, picks.slice(0, 1), carouselNodeSettings({}));
    expect(carouselShortfall(thin.slides)).toMatch(/Too few/);
  });

  it("never cuts a figure: one too long to show big becomes a text slide", () => {
    const words = said("Most people start editing at the wrong end. Charge $500 to $1,000 a clip.");
    const hook = picks[0]!;
    const range = carouselPicksFrom({
      hook,
      slides: [
        {
          kind: "number",
          number: "$500 to $1,000",
          title: "a clip",
          said: "Charge $500 to $1,000 a clip.",
        },
      ],
    });
    expect(range[1]!.number).toBe("$500 to $1,000");
    const { slides } = carouselFromPicks(words, range, carouselNodeSettings({}));
    expect(slides[1]).toMatchObject({ kind: "point", title: "$500 to $1,000", body: "a clip" });
    // A short figure is still shown big.
    const short = carouselPicksFrom({
      hook,
      slides: [{ kind: "number", number: "$1,000", title: "a clip", said: "$1,000 a clip." }],
    });
    expect(carouselFromPicks(words, short, carouselNodeSettings({})).slides[1]).toMatchObject({
      kind: "number",
      number: "$1,000",
    });
    // The whole figure must have been said.
    const unsaid = carouselPicksFrom({
      hook,
      slides: [
        {
          kind: "number",
          number: "$500 to $2,000",
          title: "a clip",
          said: "Charge $500 to $1,000 a clip.",
        },
      ],
    });
    expect(carouselFromPicks(words, unsaid, carouselNodeSettings({})).dropped).toBe(1);
  });

  it("hands the toolkit slides that read back the same from text", () => {
    const { slides } = carouselFromPicks(WORDS, picks, carouselNodeSettings({ count: 12 }));
    const drawn = slides.map(drawnSlide);
    expect(drawn.some((slide) => "at" in slide)).toBe(false);
    expect(readSlides(slidesText(drawn))).toEqual(drawn);
  });
});

describe("Carousel From A Video", () => {
  it("is a node type and a ready-made", () => {
    const type = getNodeType("carousel")!;
    expect(type.title).toBe("Carousel From A Video");
    expect(type.brand).toEqual({ color: "color", font: "font", logo: "logo" });
    expect(savedKind("carousel")).toEqual({ kind: "carousel" });
    const starter = STARTERS.find((one) => one.id === "carousel-from-video")!;
    expect(starter.nodes.map((node) => node.kind)).toEqual(["carousel"]);
    expect(getNodeType("step:image-carousel")?.title).toBe("Make A Carousel");
  });
});
