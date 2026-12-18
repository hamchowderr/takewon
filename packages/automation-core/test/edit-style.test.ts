import { describe, expect, test } from "vitest";

import {
  applyEditStyles,
  type AutomationEdge,
  type AutomationNode,
  busyAt,
  CLEANUP_DEFAULTS,
  EDIT_STYLE_KIND,
  type EditStyleRecipe,
  editStyleSettings,
  GRADE_STEP,
  LOUDNESS_STEP,
  MUSIC_STEP,
  recipeText,
  stepsAfter,
  STYLE_BUSY,
  tidyRecipe,
  withStrength,
} from "../src";

const recipe: EditStyleRecipe = {
  cut: { cutPausesOver: 0.5, leavePause: 0.2, retakes: true },
  captions: { style: "Clean" },
  graphics: {
    preset: "business-numbers",
    plan: false,
    behind: true,
    outline: false,
    punchIns: false,
  },
  broll: { often: "medium", seconds: 3, look: "window" },
  grade: { brightness: 0, contrast: 1.1, saturation: 1, warmth: 0.2 },
  sounds: "light",
  music: true,
  loudness: true,
};

const node = (
  id: string,
  kind: AutomationNode["kind"],
  input: Record<string, unknown> = {},
  stepId?: string,
) => ({ id, kind, input, ...(stepId ? { stepId } : {}) }) as AutomationNode;

const chain = (ids: string[]): AutomationEdge[] =>
  ids.slice(1).map((target, at) => ({ id: `e${at}`, source: ids[at]!, target }) as AutomationEdge);

const graph = () => {
  const nodes = [
    node("t", "step", {}, "upload"),
    node("s", EDIT_STYLE_KIND, { style: "builtin:edit_style/boardroom", strength: "normal" }),
    node("c", "cleanup", { cutPausesOver: CLEANUP_DEFAULTS.cutPausesOver }),
    node("b", "broll"),
    node("m", "motion", { style: "team", busy: STYLE_BUSY }),
    node("cap", "step", {}, "video-caption"),
    node("g", "step", {}, GRADE_STEP),
    node("mu", "step", {}, MUSIC_STEP),
    node("l", "step", {}, LOUDNESS_STEP),
  ];
  return { nodes, edges: chain(nodes.map((one) => one.id)) };
};

const byId = (nodes: AutomationNode[]) => Object.fromEntries(nodes.map((one) => [one.id, one]));

describe("Edit In A Style", () => {
  test("fills every step after it that is empty or at its default", () => {
    const { nodes, edges } = graph();
    const out = byId(
      applyEditStyles(nodes, edges, { s: { recipe, strength: "normal" } }, { hasMusic: true }),
    );
    expect(out.c!.input).toMatchObject({ cutPausesOver: 0.5, leavePause: 0.2, retakes: true });
    expect(out.b!.input).toMatchObject({ often: "medium", look: "window" });
    expect(out.m!.input).toMatchObject({
      style: "business-numbers",
      behind: true,
      busy: busyAt("business-numbers", "normal"),
      sounds: "light",
    });
    expect(out.cap!.input.caption_style).toBe("Clean");
    expect(out.g!.input).toMatchObject({ contrast: 1.1, warmth: 0.2 });
    expect(out.mu!.off).toBeFalsy();
    expect(out.l!.off).toBeFalsy();
  });

  test("leaves a setting changed by hand alone", () => {
    const { nodes, edges } = graph();
    nodes[2] = node("c", "cleanup", { cutPausesOver: 2 });
    nodes[5] = node("cap", "step", { caption_style: "Karaoke" }, "video-caption");
    const out = byId(
      applyEditStyles(nodes, edges, { s: { recipe, strength: "normal" } }, { hasMusic: true }),
    );
    expect(out.c!.input.cutPausesOver).toBe(2);
    expect(out.cap!.input.caption_style).toBe("Karaoke");
  });

  test("turns off the steps for parts the style leaves out", () => {
    const { nodes, edges } = graph();
    const bare = {
      ...recipe,
      captions: null,
      graphics: null,
      broll: null,
      grade: null,
      music: false,
    };
    const out = byId(
      applyEditStyles(
        nodes,
        edges,
        { s: { recipe: bare, strength: "normal" } },
        { hasMusic: true },
      ),
    );
    for (const id of ["b", "m", "cap", "g", "mu"]) expect(out[id]!.off, id).toBe(true);
    expect(out.c!.off).toBeFalsy();
  });

  test("turns music off when the brand kit has none", () => {
    const { nodes, edges } = graph();
    const out = byId(
      applyEditStyles(nodes, edges, { s: { recipe, strength: "normal" } }, { hasMusic: false }),
    );
    expect(out.mu!.off).toBe(true);
  });

  test("turns plan, sound and loudness steps on or off with the style", () => {
    const nodes = [
      node("s", EDIT_STYLE_KIND, { style: "builtin:edit_style/boardroom", strength: "normal" }),
      node("bp", "broll-plan"),
      node("mp", "motion-plan"),
      node("fx", "sound-effects", { level: "team" }),
      node("l", "step", {}, LOUDNESS_STEP),
      node("mu", "step", { music_url: "https://example.com/song.mp3" }, MUSIC_STEP),
    ];
    const edges = chain(nodes.map((one) => one.id));
    const lay = (changes: Partial<EditStyleRecipe>) =>
      byId(
        applyEditStyles(
          nodes,
          edges,
          { s: { recipe: { ...recipe, ...changes }, strength: "normal" } },
          { hasMusic: false },
        ),
      );
    const on = lay({ graphics: { ...recipe.graphics!, plan: true } });
    expect(on.bp!.off).toBeFalsy();
    expect(on.mp!.off).toBeFalsy();
    expect(on.fx!.input.level).toBe("light");
    expect(on.l!.off).toBeFalsy();
    expect(on.mu!.off, "its own music file keeps music on").toBeFalsy();
    const off = lay({ broll: null, sounds: "off", loudness: false });
    for (const id of ["bp", "mp", "fx", "l"]) expect(off[id]!.off, id).toBe(true);
  });

  test("changes nothing before it, or when its style is missing", () => {
    const { nodes, edges } = graph();
    expect(applyEditStyles(nodes, edges, {}, { hasMusic: true })).toEqual(nodes);
    const out = byId(
      applyEditStyles(nodes, edges, { s: { recipe, strength: "normal" } }, { hasMusic: true }),
    );
    expect(out.t).toEqual(nodes[0]);
    expect(stepsAfter("s", edges).has("t")).toBe(false);
  });

  test("Light is gentler and Strong is harder", () => {
    const light = withStrength(recipe, "light");
    const strong = withStrength(recipe, "strong");
    expect(light.cut!.cutPausesOver).toBe(0.75);
    expect(strong.cut!.cutPausesOver).toBe(0.35);
    expect(light.broll!.often).toBe("light");
    expect(strong.broll!.often).toBe("busy");
    expect(light.sounds).toBe("off");
    expect(strong.sounds).toBe("heavy");
    expect(withStrength(recipe, "normal")).toBe(recipe);
  });

  test("reads its settings safely", () => {
    expect(
      editStyleSettings({ style: " builtin:edit_style/keynote ", strength: "strong" }),
    ).toEqual({
      style: "builtin:edit_style/keynote",
      strength: "strong",
    });
    expect(editStyleSettings({ strength: "loud" })).toEqual({ style: "", strength: "normal" });
  });

  test("tidies a saved recipe into range", () => {
    const tidy = tidyRecipe({
      cut: { cutPausesOver: 99, leavePause: -1 },
      captions: { style: "" },
      graphics: { preset: "not-a-preset" },
      sounds: "deafening",
    });
    expect(tidy.cut).toEqual({ cutPausesOver: 5, leavePause: 0, retakes: true });
    expect(tidy.captions).toEqual({ style: "" });
    expect(tidy.graphics).toBeNull();
    expect(tidy.sounds).toBe("off");
  });

  test("says what it does in plain lines", () => {
    const text = recipeText("Boardroom", recipe, "strong");
    expect(text).toContain("Edit style: Boardroom (Strong).");
    expect(text).toContain("Captions: Clean.");
    expect(text).toContain("words behind the speaker");
  });
});
