import { getPreset, recipeText, withStrength } from "@takewon/automation-core";
import { describe, expect, test } from "vitest";

import { BUILTIN_EDIT_STYLES, builtinEntry, editStyleRecipe, searchEntries } from "../src";

const recipeOf = (slug: string) => {
  const entry = builtinEntry(`builtin:edit_style/${slug}`);
  if (!entry) throw new Error(`no ${slug}`);
  return editStyleRecipe(entry, builtinEntry);
};

describe("Takewon's own edit styles", () => {
  test("ship twelve, each with a Title Case name and a filmed group", () => {
    expect(BUILTIN_EDIT_STYLES).toHaveLength(12);
    for (const entry of BUILTIN_EDIT_STYLES) {
      expect(entry.kind).toBe("edit_style");
      expect(entry.name, entry.id).toMatch(/^[A-Z][a-z]*( [A-Z][a-z]*)*$/);
      expect(entry.group, entry.id).toBeTruthy();
      expect(entry.whenNotTo.length, entry.id).toBeGreaterThan(5);
    }
  });

  test("every reference in a style points at an entry that exists", () => {
    for (const entry of BUILTIN_EDIT_STYLES) {
      const items = (entry.body.items as { ref?: string }[]) ?? [];
      for (const item of items) {
        if (item.ref) expect(builtinEntry(item.ref), `${entry.id} -> ${item.ref}`).not.toBeNull();
      }
    }
  });

  test("each resolves to a recipe the steps can use", () => {
    for (const entry of BUILTIN_EDIT_STYLES) {
      const recipe = editStyleRecipe(entry, builtinEntry);
      if (recipe.graphics) expect(getPreset(recipe.graphics.preset), entry.id).toBeTruthy();
      expect(recipeText(entry.name, recipe, "normal")).toContain(entry.name);
    }
  });

  test("Boardroom: tight cuts, clean captions, numbers behind you, music", () => {
    const recipe = recipeOf("boardroom");
    expect(recipe.cut).toEqual({ cutPausesOver: 0.5, leavePause: 0.2, retakes: true });
    expect(recipe.captions).toEqual({ style: "Clean" });
    expect(recipe.graphics).toMatchObject({ preset: "business-numbers", behind: true });
    expect(recipe.music).toBe(true);
    expect(recipe.loudness).toBe(true);
  });

  test("Just Captions keeps the team's caption style and adds nothing else", () => {
    const recipe = recipeOf("just-captions");
    expect(recipe.captions).toEqual({ style: "" });
    expect(recipe.graphics).toBeNull();
    expect(recipe.broll).toBeNull();
    expect(recipe.sounds).toBe("off");
    expect(recipeText("Just Captions", recipe, "normal")).toContain("your team's style");
  });

  test("Bare Take only cuts the pauses", () => {
    const recipe = recipeOf("bare-take");
    expect(recipe.cut).not.toBeNull();
    expect(recipe.captions).toBeNull();
    expect(recipe.graphics).toBeNull();
    expect(recipe.music).toBe(false);
  });

  test("Strong cuts tighter than Light", () => {
    const recipe = recipeOf("rapid-fire");
    const light = withStrength(recipe, "light");
    const strong = withStrength(recipe, "strong");
    expect(strong.cut!.cutPausesOver).toBeLessThan(light.cut!.cutPausesOver);
  });

  test("can be found by what they are for", () => {
    const found = searchEntries(BUILTIN_EDIT_STYLES, { query: "podcast" });
    expect(found[0]?.name).toBe("Two Mics");
  });
});
