import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  THUMBNAIL_KITS,
  THUMBNAIL_LAYOUTS,
  THUMBNAIL_PLATFORMS,
  THUMBNAIL_SETS,
  getStep,
  hexColor,
  thumbnailWords,
  userInputSchema,
  versionLayouts,
} from "../src";

type Schema = {
  properties?: Record<string, Schema>;
  items?: Schema;
  enum?: unknown[];
  maxLength?: number;
  maximum?: number;
};
const toolkit: Record<string, Schema> = JSON.parse(
  fs.readFileSync(new URL("./toolkit-schemas.json", import.meta.url), "utf8"),
);
const route = toolkit["/v1/image/thumbnail"]!;
const step = getStep("image-thumbnail")!;

function build(settings: Record<string, unknown>) {
  const blanks = userInputSchema(step).parse({
    video_url: "https://x.example/talk.mp4",
    ...settings,
  });
  return step.toRequest!(blanks as never, {}) as Record<string, unknown>;
}

/** Every field of the body is one the toolkit takes, with a value it allows. */
function expectToolkitTakes(body: Record<string, unknown>) {
  const fields = route.properties!;
  for (const [key, value] of Object.entries(body)) {
    expect(Object.keys(fields), key).toContain(key);
    const field = fields[key]!;
    if (field.enum) expect(field.enum).toContain(value);
    if (field.items?.enum)
      for (const one of value as unknown[]) expect(field.items.enum).toContain(one);
    if (field.maxLength) expect((value as string).length).toBeLessThanOrEqual(field.maxLength);
    if (field.maximum) expect(value as number).toBeLessThanOrEqual(field.maximum);
    if (field.properties) {
      for (const inner of Object.keys(value as object))
        expect(Object.keys(field.properties)).toContain(inner);
    }
  }
}

describe("Make Thumbnails", () => {
  it("is listed, takes the video and makes files", () => {
    expect(step.title).toBe("Make Thumbnails");
    expect(step.endpoint).toBe("/v1/image/thumbnail");
    expect(step.output).toBe("files");
    expect(step.primaryInput).toBe("video_url");
    expect(step.brandInputs).toEqual({
      primary_color: "color",
      heading_font: "font",
      logo_url: "logo",
    });
    expect(step.startInputs).toEqual({ file_name: "file_name" });
  });

  it("asks for three YouTube versions of Big Face by default", () => {
    const body = build({ words: "We went to the moon" });
    expect(body).toMatchObject({
      video_url: "https://x.example/talk.mp4",
      layout: "big_face",
      versions: 3,
      platforms: ["youtube"],
      words: "We went to the moon",
      text_style: { all_caps: true },
    });
    expectToolkitTakes(body);
  });

  it("sends only what the toolkit takes, for every layout and platform set", () => {
    for (const layout of THUMBNAIL_LAYOUTS) {
      for (const made_for of Object.keys(THUMBNAIL_SETS)) {
        expectToolkitTakes(
          build({
            words: "Three *big* lessons in 5 minutes",
            episode: "EP 12",
            after_second: 40,
            layout,
            other_layout: "headline_bar",
            made_for,
            primary_color: "#FFCC00",
            heading_font: "Anton",
            logo_url: "https://x.example/logo.png",
            png: true,
          }),
        );
      }
    }
  });

  it("puts the brand into one brand object, in hex", () => {
    const body = build({
      words: "Hi",
      primary_color: "gold",
      heading_font: "Anton",
      logo_url: "https://x.example/l.png",
    });
    expect(body.brand).toEqual({
      primary: "#ffd700",
      heading_font: "Anton",
      logo_url: "https://x.example/l.png",
    });
    expect(build({ words: "Hi" }).brand).toBeUndefined();
  });

  it("takes the words from the file that started the run", () => {
    expect(build({ file_name: "Moon_landing-interview.mp4" }).words).toBe("Moon landing interview");
  });

  it("makes clean covers when the file name is only a camera number", () => {
    const body = build({ file_name: "IMG_4521.MOV", layout: "big_face", other_layout: "sticker" });
    expect(body.layout).toBe("clean_cover");
    expect(body.words).toBeUndefined();
    expect(body.layouts).toBeUndefined();
  });

  it("makes a Headline Bar instead of a Big Number when the words hold no number", () => {
    expect(build({ words: "Lessons from orbit", layout: "big_number" }).layout).toBe(
      "headline_bar",
    );
    expect(build({ words: "5 lessons from orbit", layout: "big_number" }).layout).toBe(
      "big_number",
    );
  });

  it("sends the episode and the after picture's time only to the layouts that use them", () => {
    expect(build({ words: "Hi", layout: "episode", episode: "S2 E4" }).episode).toBe("S2 E4");
    expect(build({ words: "Hi", layout: "big_face", episode: "S2 E4" }).episode).toBeUndefined();
    expect(build({ words: "Hi", layout: "before_after", after_second: 30 }).after_second).toBe(30);
    expect(
      build({ words: "Hi", layout: "headline_bar", after_second: 30 }).after_second,
    ).toBeUndefined();
  });

  it("sends the other layout for the versions to take turns with", () => {
    expect(build({ words: "Hi", other_layout: "headline_bar" }).layouts).toEqual(["headline_bar"]);
    expect(build({ words: "Hi", other_layout: "big_face" }).layouts).toBeUndefined();
  });

  it("names each file for its platform and version", () => {
    const input = { made_for: "youtube_and_vertical", versions: 2 };
    expect(step.outputLabels!(input, 8)).toEqual([
      "yt_v1",
      "shorts_v1",
      "reels_v1",
      "tiktok_v1",
      "yt_v2",
      "shorts_v2",
      "reels_v2",
      "tiktok_v2",
    ]);
    expect(step.outputLabels!({ made_for: "youtube", versions: 1, png: true }, 2)).toEqual([
      "yt_v1",
      "yt_v1",
    ]);
  });

  it("knows every platform the toolkit makes", () => {
    expect(Object.keys(THUMBNAIL_PLATFORMS).sort()).toEqual(
      [...route.properties!.platforms!.items!.enum!].sort(),
    );
    for (const set of Object.values(THUMBNAIL_SETS)) {
      for (const platform of set.platforms) expect(THUMBNAIL_PLATFORMS[platform]).toBeDefined();
    }
  });
});

describe("thumbnail helpers", () => {
  it("keeps words short", () => {
    expect(thumbnailWords("one two three four five six seven eight nine ten", undefined)).toBe(
      "one two three four five six seven eight",
    );
    expect(thumbnailWords("  ", "GX010234.MP4")).toBe("");
    expect(thumbnailWords(undefined, "PXL_20261129_101500.mp4")).toBe("");
    expect(thumbnailWords(undefined, "Q3 recap.mp4")).toBe("Q3 recap");
  });

  it("turns colour names into hex and leaves unknown ones to the default", () => {
    expect(hexColor("#FFCC00")).toBe("#ffcc00");
    expect(hexColor("White")).toBe("#ffffff");
    expect(hexColor("chartreuse")).toBeUndefined();
    expect(hexColor(undefined)).toBeUndefined();
  });

  it("lets versions take turns between two layouts", () => {
    expect(versionLayouts("big_face", "headline_bar", 3)).toEqual([
      "big_face",
      "headline_bar",
      "big_face",
    ]);
    expect(versionLayouts("sticker", undefined, 2)).toEqual(["sticker", "sticker"]);
  });
});

describe("the built-in thumbnail kits", () => {
  it("are kit entries the step can use, one for each layout", () => {
    expect(THUMBNAIL_KITS.map((entry) => entry.body.settings.layout).sort()).toEqual(
      [...THUMBNAIL_LAYOUTS].sort(),
    );
    for (const entry of THUMBNAIL_KITS) {
      expect(entry.id).toMatch(/^builtin:kit\/thumbnail-[a-z-]+$/);
      expect(entry.kitKind).toBe("thumbnail");
      expect(entry.whenToUse && entry.whenNotTo && entry.summary).toBeTruthy();
      // Applying a kit is filling the step's settings: they must be settings it takes.
      expect(() => build({ words: "Hi", ...entry.body.settings })).not.toThrow();
      // Brand values come from the brand kit, never from the kit itself.
      expect(JSON.stringify(entry.body)).not.toMatch(/#|font|logo/);
    }
  });
});
