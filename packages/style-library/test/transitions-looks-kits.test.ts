import { JOIN_TRANSITIONS, getStep, lookRequest, userInputSchema } from "@takewon/step-catalog";
import { describe, expect, test } from "vitest";

import {
  BUILTIN_GRADES,
  BUILTIN_JOIN_TRANSITIONS,
  BUILTIN_LOOKS_KITS,
  BUILTIN_TRANSITIONS_KITS,
  builtinEntry,
  frameLookFromKit,
  gradeId,
  joinTransitionFromKit,
  joinTransitionId,
  kitMarksSections,
  searchEntries,
} from "../src";

const entryOf = (id: string) => builtinEntry(id);
const kit = (slug: string) => builtinEntry(`builtin:kit/${slug}`)!;

describe("transitions kits", () => {
  test("every join the toolkit draws is a library entry with a name of its own", () => {
    expect(BUILTIN_JOIN_TRANSITIONS).toHaveLength(JOIN_TRANSITIONS.length);
    const names = new Set(BUILTIN_JOIN_TRANSITIONS.map((entry) => entry.name));
    expect(names.size).toBe(JOIN_TRANSITIONS.length);
    expect(builtinEntry(joinTransitionId("whip"))!.body.toolkit).toEqual({
      type: "whip",
      endpoint: "/v1/video/concatenate",
    });
  });

  test("each kit gives a join the Join Videos step takes", () => {
    const join = getStep("video-concatenate")!;
    for (const one of BUILTIN_TRANSITIONS_KITS) {
      const transition = joinTransitionFromKit(one, entryOf, { color: "#FF2A6D" });
      expect(transition, one.name).not.toBeNull();
      const blanks = {
        video_urls: [
          { video_url: "https://a.example/1.mp4" },
          { video_url: "https://a.example/2.mp4" },
        ],
        transition,
      };
      expect(userInputSchema(join).safeParse(blanks).success, one.name).toBe(true);
    }
  });

  test("a dip fades through the brand colour, and other joins carry none", () => {
    expect(
      joinTransitionFromKit(kit("transitions-brand-dip"), entryOf, { color: "#123456" }),
    ).toEqual({ type: "dip", duration: 0.6, color: "#123456" });
    expect(joinTransitionFromKit(kit("transitions-punchy"), entryOf, { color: "#123456" })).toEqual(
      {
        type: "whip",
        duration: 0.25,
      },
    );
    expect(joinTransitionFromKit(kit("transitions-clean"), entryOf)).toEqual({ type: "cut" });
    expect(kitMarksSections(kit("transitions-soft"))).toBe(true);
    expect(kitMarksSections(kit("transitions-clean"))).toBe(false);
  });

  test("a kit pointing at something that is not a join gives nothing", () => {
    const broken = {
      ...kit("transitions-soft"),
      body: { items: [{ ref: gradeId("warm"), role: "join" }] },
    };
    expect(joinTransitionFromKit(broken, entryOf)).toBeNull();
    expect(joinTransitionFromKit(kit("looks-warm-creator"), entryOf)).toBeNull();
  });
});

describe("looks kits", () => {
  test("every grade stays inside the ranges a saved look keeps", () => {
    for (const grade of BUILTIN_GRADES) {
      const look = frameLookFromKit(grade, entryOf)!;
      expect(look, grade.name).toMatchObject(grade.body);
    }
  });

  test("each kit is a grade and a fill, ready for the Match A Saved Look step", () => {
    expect(BUILTIN_LOOKS_KITS.length).toBeGreaterThanOrEqual(5);
    for (const one of BUILTIN_LOOKS_KITS) {
      const look = frameLookFromKit(one, entryOf, "wide")!;
      expect(look.shape).toBe("wide");
      const request = lookRequest("https://a.example/1.mp4", look);
      expect(JSON.stringify(request)).toContain("1920:1080");
    }
    expect(frameLookFromKit(kit("looks-warm-creator"), entryOf)).toEqual({
      shape: "vertical",
      fill: "blur",
      brightness: 0.02,
      contrast: 1.05,
      saturation: 1.1,
      warmth: 0.4,
    });
  });

  test("black and white takes the colour out", () => {
    const look = frameLookFromKit(kit("looks-black-and-white"), entryOf)!;
    expect(look.saturation).toBe(0);
    expect(JSON.stringify(lookRequest("u", look))).toContain("saturation=0");
  });

  test("kits and grades are found by search", () => {
    expect(searchEntries(BUILTIN_LOOKS_KITS, { query: "moody" })[0]?.name).toBe("Moody Film");
    expect(
      searchEntries(BUILTIN_TRANSITIONS_KITS, { query: "whip", kitKind: "transitions" })[0]?.name,
    ).toBe("Punchy Whips");
  });
});
