import { describe, expect, test } from "vitest";

import { nodeLook, toolLook } from "./node-look";

const look = (kind: string, input: Record<string, unknown> = {}, stepId?: string) =>
  nodeLook({ kind, input, stepId } as Parameters<typeof nodeLook>[0]).kind;

describe("a step's second line on the canvas", () => {
  test.each([
    ["clips", {}, "No platform picked"],
    ["clips", { platform: "TikTok" }, "TikTok"],
    ["moments", {}, "No platform picked"],
    ["moments", { platform: "Reels" }, "5 for Reels"],
    ["moments", { platform: "Reels", count: 3 }, "3 for Reels"],
    ["broll", {}, "Regularly, from library and stock"],
    ["broll", { often: "busy", sources: "stock" }, "Often, from free stock"],
    ["broll", { often: "light", sources: "library" }, "Now and then, from your library"],
    ["broll-plan", {}, "AI picks the moments"],
    ["chapters", {}, "From the transcript"],
    ["motion-plan", {}, "AI plans the pieces"],
    ["motion", { style: "no-such-style" }, "Your team's style"],
    ["cleanup", { hooks: "none" }, "One cleaned video"],
    ["cleanup", { hooks: "count" }, "First takes are hooks"],
    ["cleanup", {}, "Splits hook takes you name"],
    ["sound-effects", { level: "heavy" }, "On every number"],
    ["sound-effects", { level: "light" }, "A few"],
    ["sound-effects", {}, "Your team's level"],
    ["export", {}, "Premiere, Resolve, Final Cut"],
    ["agent", {}, "Needs a prompt"],
  ])("%s %j says %s", (kind, input, words) => {
    expect(look(kind, input)).toBe(words);
  });

  test("an unknown word from a table falls back, even one an object would have", () => {
    expect(look("cleanup", { hooks: "constructor" })).toBe("Splits hook takes you name");
  });

  test("a catalog step that is gone says so", () => {
    expect(look("step", {}, "no-such-step")).toBe("No longer in the catalog");
  });

  test("an Agent tool takes the look of the step it runs, and nothing for other tools", () => {
    expect(toolLook("search")).toBeUndefined();
    expect(toolLook("step:no-such-step")?.tint).toBe("text-muted-foreground");
  });
});
