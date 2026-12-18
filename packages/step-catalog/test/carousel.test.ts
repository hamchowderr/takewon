import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  allSteps,
  CAROUSEL_LAYOUTS,
  CAROUSEL_STEP,
  callStep,
  carouselColour,
  carouselLibraryId,
  carouselPage,
  carouselRequest,
  getStep,
  readSlides,
  type Slide,
  slidesProblem,
  slidesText,
  StepSetupError,
  userInputSchema,
} from "../src";

type Schema = {
  type?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  enum?: unknown[];
  pattern?: string;
  maxLength?: number;
  maxItems?: number;
  minItems?: number;
  additionalProperties?: boolean;
};

const toolkit: Record<string, Schema> = JSON.parse(
  fs.readFileSync(new URL("./toolkit-schemas.json", import.meta.url), "utf8"),
);

/** A type's own checks: what it refuses, or `only` when the value is not that type at all. */
type TypeCheck = (value: unknown, schema: Schema, path: string) => string[] | { only: string };

const lengthProblems = (count: number, schema: Schema, path: string, many: string) => [
  ...(schema.maxItems !== undefined && count > schema.maxItems ? [`${path}: ${many}`] : []),
  ...(schema.minItems !== undefined && count < schema.minItems ? [`${path}: few`] : []),
];

const TYPE_CHECKS: Record<string, TypeCheck> = {
  string: (value, schema, path) => {
    if (typeof value !== "string") return { only: `${path}: not text` };
    return [
      ...(schema.pattern && !new RegExp(schema.pattern).test(value) ? [`${path}: pattern`] : []),
      ...(schema.maxLength !== undefined && value.length > schema.maxLength
        ? [`${path}: long`]
        : []),
    ];
  },
  boolean: (value, _schema, path) =>
    typeof value === "boolean" ? [] : [`${path}: not true or false`],
  array: (value, schema, path) => {
    if (!Array.isArray(value)) return { only: `${path}: not a list` };
    return [
      ...lengthProblems(value.length, schema, path, "many"),
      ...value.flatMap((item, at) => refused(item, schema.items ?? {}, `${path}[${at}]`)),
    ];
  },
  object: (value, schema, path) => {
    if (!value || typeof value !== "object") return { only: `${path}: not an object` };
    const record = value as Record<string, unknown>;
    const missing = (schema.required ?? [])
      .filter((key) => !(key in record))
      .map((key) => `${path}.${key}: missing`);
    return [
      ...missing,
      ...Object.entries(record).flatMap(([key, item]) => refusedProperty(key, item, schema, path)),
    ];
  },
};

/** What an object's schema refuses in one of its properties. */
function refusedProperty(key: string, item: unknown, schema: Schema, path: string): string[] {
  const inner = schema.properties?.[key];
  if (inner) return refused(item, inner, `${path}.${key}`);
  return schema.additionalProperties === false ? [`${path}.${key}: unknown`] : [];
}

/** What the toolkit's own JSON schema would refuse in a value, as paths. */
function refused(value: unknown, schema: Schema, path = "$"): string[] {
  const found =
    schema.enum && !schema.enum.includes(value) ? [`${path}: not one of the choices`] : [];
  const check = schema.type ? TYPE_CHECKS[schema.type] : undefined;
  if (!check) return found;
  const more = check(value, schema, path);
  return Array.isArray(more) ? [...found, ...more] : [more.only];
}

const SAMPLE = `Five habits that doubled my output
Swipe to see them

List: The habits
- Plan the night before
- One task at a time
- Walk after lunch

Number: 73%
of people check email first thing
And lose the morning to it

Quote: "Done is better than perfect."
— Ana Ruiz

Start tomorrow
Pick one habit and keep it for a week.

CTA: Follow for more
Save this for later`;

describe("readSlides", () => {
  it("reads one slide a block, guessing the kind when none is given", () => {
    const slides = readSlides(SAMPLE);
    expect(slides.map((slide) => slide.kind)).toEqual([
      "hook",
      "list",
      "number",
      "quote",
      "point",
      "cta",
    ]);
    expect(slides[0]).toEqual({
      kind: "hook",
      title: "Five habits that doubled my output",
      body: "Swipe to see them",
    });
    expect(slides[1]!.items).toEqual([
      "Plan the night before",
      "One task at a time",
      "Walk after lunch",
    ]);
    expect(slides[2]).toEqual({
      kind: "number",
      number: "73%",
      title: "of people check email first thing",
      body: "And lose the morning to it",
    });
    expect(slides[3]).toEqual({
      kind: "quote",
      title: "Done is better than perfect.",
      who: "Ana Ruiz",
    });
    expect(slides[5]).toEqual({
      kind: "cta",
      title: "Follow for more",
      body: "Save this for later",
    });
  });

  it("reads a list without its name, numbered points and pictures", () => {
    const [slide, next] = readSlides(
      "Three tools\n1. A timer\n2) A notebook\n\nThe desk\nPicture: https://example.com/desk.jpg",
    );
    expect(slide).toEqual({ kind: "list", title: "Three tools", items: ["A timer", "A notebook"] });
    expect(next).toEqual({
      kind: "point",
      title: "The desk",
      image: "https://example.com/desk.jpg",
    });
  });

  it("splits on three dashes when slides need blank lines of their own", () => {
    const slides = readSlides("Hook: First\n\nstill the first\n---\nSecond");
    expect(slides).toHaveLength(2);
    expect(slides[0]!.body).toBe("still the first");
    expect(readSlides("   \n\n ")).toEqual([]);
  });

  it("gives back text that reads as the same slides", () => {
    const slides = readSlides(SAMPLE);
    expect(readSlides(slidesText(slides))).toEqual(slides);
    const odd: Slide[] = [
      { kind: "point", title: "Starts with a point" },
      { kind: "hook", title: "A second hook" },
      { kind: "list", title: "Empty list", items: ["one"] },
      { kind: "point", title: "Point with items", items: ["a", "b"] },
      { kind: "cta", title: "Bye", body: "See you" },
    ];
    expect(readSlides(slidesText(odd))).toEqual(odd);
  });

  it("moves words up to the title when a slide has none, and keeps a number's words below it", () => {
    expect(
      slidesText([
        { kind: "point", body: "Only words" },
        { kind: "number", number: "73%", body: "of people" },
      ]),
    ).toBe("Point: Only words\n\nNumber: 73%\nof people");
    expect(readSlides("Big claim\n— Ann")).toEqual([
      { kind: "quote", title: "Big claim", who: "Ann" },
    ]);
  });
});

describe("slidesProblem", () => {
  it("names the slide that cannot be drawn", () => {
    expect(slidesProblem([])).toBe("Write at least one slide.");
    expect(slidesProblem(readSlides("Number:\nNo figure"))).toBe(
      "Slide 1 is a number with no number.",
    );
    expect(slidesProblem([{ kind: "point" }, { kind: "list", title: "x" }])).toBe(
      "Slide 1 has no words.",
    );
    expect(slidesProblem([{ kind: "list", title: "x" }])).toMatch(/list with no points/);
    expect(slidesProblem([{ kind: "point", title: "x".repeat(201) }])).toMatch(/under 200/);
    expect(slidesProblem([{ kind: "list", title: "x", items: Array(7).fill("a") }])).toMatch(
      /6 at most/,
    );
    expect(slidesProblem(Array(21).fill({ kind: "point", title: "x" }))).toMatch(/at most 20/);
    expect(slidesProblem([{ kind: "point", title: "x", image: "upload:abc" }])).toMatch(/https/);
    // A figure too long to show big is refused whole, never cut.
    const range = readSlides("Number: $500 to $1,000\nA clip");
    expect(range[0]!.number).toBe("$500 to $1,000");
    expect(slidesProblem(range)).toMatch(/number is too long/);
    expect(slidesProblem(readSlides(SAMPLE))).toBeNull();
  });
});

describe("carouselRequest", () => {
  it("builds a request the toolkit's own schema takes", () => {
    const request = carouselRequest({
      slides: SAMPLE,
      layout: "magazine",
      size: "1:1",
      primary: "#1d4ed8",
      text_color: "white",
      heading_font: "The Bold Font",
      logo: "https://example.com/logo.png",
      handle: "@anaruiz",
      name: "Ana Ruiz",
      swipe: false,
    });
    expect(refused(request, toolkit["/v1/image/carousel"]!)).toEqual([]);
    expect(request).toMatchObject({
      layout: "magazine",
      size: "1:1",
      formats: ["png", "pdf", "zip"],
      brand: {
        primary: "#1D4ED8",
        text: "#FFFFFF",
        heading_font: "The Bold Font",
        logo: "https://example.com/logo.png",
        handle: "@anaruiz",
        name: "Ana Ruiz",
      },
      show: { swipe: false },
    });
  });

  it("leaves out brand values the toolkit would refuse", () => {
    const request = carouselRequest({
      slides: "Hi",
      layout: "headline",
      size: "4:5",
      primary: "chartreuse",
      heading_font: "A font name far too long to be one the toolkit has installed on it at all",
      logo: "upload:abc",
    });
    expect(request.brand).toBeUndefined();
    expect(refused(request, toolkit["/v1/image/carousel"]!)).toEqual([]);
  });

  it("refuses slides it cannot draw with the reason", () => {
    expect(() =>
      carouselRequest({ slides: "List: Empty", layout: "headline", size: "4:5" }),
    ).toThrow(StepSetupError);
  });
});

describe("Make A Carousel", () => {
  it("is a step with the brand filled in and the six layouts", () => {
    const step = getStep(CAROUSEL_STEP)!;
    expect(allSteps).toContain(step);
    expect(step.endpoint).toBe("/v1/image/carousel");
    expect(step.output).toBe("files");
    expect(step.brandInputs).toEqual({ primary: "color", heading_font: "font", logo: "logo" });
    const parsed = userInputSchema(step).parse({ slides: "Hello" });
    expect(parsed).toMatchObject({ layout: "headline", size: "4:5", footer: true, swipe: true });
    expect(CAROUSEL_LAYOUTS.map((one) => one.id)).toEqual(
      toolkit["/v1/image/carousel"]!.properties!.layout!.enum,
    );
    expect(carouselLibraryId("full-bleed")).toBe("builtin:kit/carousel-full-bleed");
  });

  it("is described to the agent with the same six looks", () => {
    // The agent server has its own copy, as it does not depend on this package.
    const agent = fs.readFileSync(
      new URL("../../agent/src/mastra/takewon/carousel.ts", import.meta.url),
      "utf8",
    );
    const looks = agent.slice(agent.indexOf("CAROUSEL_LOOKS = {"), agent.indexOf("} as const;"));
    const copied = [...looks.matchAll(/^\s+"?([a-z-]+)"?: "([^"]+)",$/gm)].map(([, id, about]) => ({
      id,
      about,
    }));
    expect(copied).toEqual(CAROUSEL_LAYOUTS.map((one) => ({ id: one.id, about: one.description })));
  });

  it("sends the toolkit the drawn request", async () => {
    const calls: { url: string; body: unknown }[] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ code: 202, job_id: "j1" }), { status: 202 });
    }) as unknown as typeof fetch;
    await callStep(
      { baseUrl: "https://toolkit.example.com", apiKey: "k" },
      getStep(CAROUSEL_STEP)!,
      { slides: "Hook: Hello\n\nCTA: Bye", primary: "#FF0000" },
      { fetch: fetcher, webhookUrl: "https://dash.example.com/hook", id: "job" },
    );
    expect(calls[0]!.url).toBe("https://toolkit.example.com/v1/image/carousel");
    expect(calls[0]!.body).toMatchObject({
      slides: [
        { kind: "hook", title: "Hello" },
        { kind: "cta", title: "Bye" },
      ],
      layout: "headline",
      brand: { primary: "#FF0000" },
      webhook_url: "https://dash.example.com/hook",
      id: "job",
    });
    expect(refused(calls[0]!.body, toolkit["/v1/image/carousel"]!)).toEqual([]);
  });
});

describe("helpers", () => {
  it("reads colours and pages", () => {
    expect(carouselColour("#abcdef80")).toBe("#ABCDEF");
    expect(carouselColour("Navy")).toBe("#14213D");
    expect(carouselColour("nope")).toBeUndefined();
    expect(carouselPage("https://b.example.com/x/abc_slide-03.png?sig=1")).toBe(3);
    expect(carouselPage("https://b.example.com/x/abc_carousel.pdf")).toBe(0);
    expect(carouselPage("https://b.example.com/x/abc_slides.zip")).toBe(-1);
    expect(carouselPage("https://b.example.com/x/clip.mp4")).toBeNull();
  });
});
