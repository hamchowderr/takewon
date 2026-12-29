import { describe, expect, test } from "vitest";

import { handledFor } from "./step-handled";

const BASE = { automaticField: null, filled: {}, brandFields: {}, brand: {}, music: [] };

describe("what a step handles by itself", () => {
  test("a clean-up step reads the video and finds the pauses", () => {
    const { handled, unset } = handledFor({
      ...BASE,
      node: { id: "cleanup_1", kind: "cleanup", input: {} },
      captions: undefined,
      required: () => false,
    });
    expect(handled.map((line) => line.label)).toEqual(["Video", "Pauses"]);
    expect(unset).toEqual([]);
  });

  test("lists the team's caption word fixes and the settings an earlier step fills in", () => {
    const { handled } = handledFor({
      ...BASE,
      node: { id: "caption_1", kind: "step", stepId: "video-caption", input: {} },
      filled: { language: "Automatic. Uses the transcript's language. Fill it in to change." },
      captions: { setup: { fixes: ["a", "b"] } },
      required: () => false,
    });
    expect(handled[0]).toMatchObject({
      label: "Word fixes",
      text: "2 words your team fixes in every caption",
    });
    expect(handled.some((line) => line.text === "the transcript's language")).toBe(true);
  });

  test("a required brand setting the team has not added is asked for", () => {
    const { handled, unset } = handledFor({
      ...BASE,
      node: { id: "logo_1", kind: "step", stepId: "video-caption", input: {} },
      brandFields: { logo_url: { word: "logo", set: false } },
      captions: undefined,
      required: (name) => name === "logo_url",
    });
    expect(unset).toEqual(["logo"]);
    expect(handled.some((line) => line.label === "Logo")).toBe(false);
  });

  test("numbered settings filled the same way share one line", () => {
    const note = "each run takes the creator's hook takes from their hooks folder";
    const { handled } = handledFor({
      ...BASE,
      node: { id: "variants_1", kind: "step", stepId: "recipe-hook-variants", input: {} },
      filled: { hook_1_url: note, hook_2_url: note, hook_3_url: note },
      captions: undefined,
      required: () => false,
    });
    expect(handled.filter((line) => line.text.includes("hooks folder"))).toEqual([
      { label: "Hooks", text: note },
    ]);
  });
});
