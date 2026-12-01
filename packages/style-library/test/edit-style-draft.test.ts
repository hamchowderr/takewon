import { describe, expect, test } from "vitest";

import {
  builtinEntry,
  checkEditStyleDraft,
  type EditStyleDraft,
  editStyleRecipe,
  paceFromShots,
  type StyleEntry,
} from "../src";

const base: EditStyleDraft = {
  name: "Quiet Morning",
  summary: "Calm and warm, with captions at the top and no sounds.",
  whenToUse: "Slow talking-head videos.",
};

/** A drafted style as the library holds it, to read back the recipe a run would use. */
function entryOf(draft: EditStyleDraft, captionStyles: string[] = []): StyleEntry {
  const checked = checkEditStyleDraft(draft, captionStyles);
  if (!checked.ok) throw new Error(checked.reason);
  const { body, ...card } = checked.draft;
  return {
    id: "saved:x",
    ...card,
    owner: { level: "team", organizationId: "team_1" },
    preview: null,
    status: "draft",
    version: 1,
    body: body as unknown as Record<string, unknown>,
  };
}

describe("drafting an edit style", () => {
  test("a described style runs like a built-in one", () => {
    const recipe = editStyleRecipe(
      entryOf({
        ...base,
        filmed: "Sit-down",
        pace: "gentle",
        captions: "karaoke",
        graphics: "builtin:motion_preset/calm-creator",
        broll: "light",
        brollLook: "window",
        grade: { warmth: 0.3, brightness: 2 },
        sounds: "off",
        music: true,
      }),
      builtinEntry,
    );
    expect(recipe.cut).toMatchObject({ cutPausesOver: 1, leavePause: 0.4 });
    expect(recipe.captions).toEqual({ style: "Karaoke" });
    expect(recipe.graphics).toMatchObject({ preset: "calm-creator", plan: false });
    expect(recipe.broll).toMatchObject({ often: "light", look: "window" });
    // Out-of-range numbers are kept in range.
    expect(recipe.grade).toMatchObject({ warmth: 0.3, brightness: 0.3, contrast: 1 });
    expect(recipe.sounds).toBe("off");
    expect(recipe.music).toBe(true);
  });

  test("left out, it uses the team's captions, a normal cut and nothing else", () => {
    const recipe = editStyleRecipe(entryOf(base), builtinEntry);
    expect(recipe.cut).toMatchObject({ cutPausesOver: 0.6, leavePause: 0.25 });
    expect(recipe.captions).toEqual({ style: "" });
    expect(recipe.graphics).toBeNull();
    expect(recipe.broll).toBeNull();
    expect(recipe.grade).toBeNull();
    expect(recipe.music).toBe(false);
  });

  test("captions can be left out or be one of the team's own styles", () => {
    expect(editStyleRecipe(entryOf({ ...base, captions: "none" })).captions).toBeNull();
    expect(
      editStyleRecipe(entryOf({ ...base, captions: "brand yellow" }, ["Brand Yellow"])).captions,
    ).toEqual({ style: "Brand Yellow" });
  });

  test("groups by what it is filmed for, with search tags", () => {
    const entry = entryOf({ ...base, filmed: "Phone", tags: ["Calm", "calm"] });
    expect(entry.body.filmed).toBe("Phone");
    expect(entry.tags).toEqual(["edit style", "phone", "calm"]);
  });

  test("refuses what it can't run, saying why", () => {
    const refused = (draft: Partial<EditStyleDraft>, captionStyles: string[] = []) => {
      const checked = checkEditStyleDraft({ ...base, ...draft }, captionStyles);
      return checked.ok ? null : checked.reason;
    };
    expect(refused({ name: " " })).toMatch(/name/);
    expect(refused({ summary: "" })).toMatch(/what it does/);
    expect(refused({ captions: "Comic Sans" }, ["Brand"])).toMatch(/or one of the team's: Brand/);
    expect(refused({ graphics: "builtin:piece/lower_third" })).toMatch(/not a motion style/);
    expect(refused({ pace: "fast" as never })).toMatch(/pace/);
    expect(refused({ broll: "lots" as never })).toMatch(/B-Roll/);
    expect(refused({ sounds: "loud" as never })).toMatch(/sound level/);
  });
});

describe("the pace of a video's shots", () => {
  test.each([
    [null, "normal"],
    [1.5, "tightest"],
    [3, "tight"],
    [5, "normal"],
    [12, "gentle"],
  ] as const)("%s seconds a shot is %s", (seconds, pace) => {
    expect(paceFromShots(seconds)).toBe(pace);
  });
});
