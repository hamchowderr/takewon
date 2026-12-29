import { describe, expect, it } from "vitest";

import { captionProblems, contrast, DARK_VIDEO, kitColorProblems, readableShade } from "../src";

describe("readable colours", () => {
  it("finds a lighter shade of navy that reads on dark video", () => {
    const shade = readableShade("#1B3A6B", DARK_VIDEO, 3);
    expect(contrast(shade.toLowerCase(), DARK_VIDEO.toLowerCase())).toBeGreaterThanOrEqual(3);
    // The same blue, only lighter.
    expect(parseInt(shade.slice(5, 7), 16)).toBeGreaterThan(parseInt(shade.slice(1, 3), 16));
  });

  it("warns when a navy highlight disappears on dark video, and suggests a readable one", () => {
    const [problem, ...rest] = captionProblems({
      word_color: "#1B3A6B",
      line_color: "#FFFFFF",
      outline_color: "#000000",
      outline_width: 3,
    });
    expect(rest).toEqual([]);
    expect(problem).toMatchObject({ field: "word_color", color: "#1B3A6B" });
    expect(problem!.message).toMatch(/disappears on dark video/);
    expect(contrast(problem!.suggestion.toLowerCase(), "#111111")).toBeGreaterThanOrEqual(3);
  });

  it("reads words on a box against the box, and passes a yellow highlight with an outline", () => {
    expect(
      captionProblems({
        word_color: "#FFCC00",
        line_color: "#FFFFFF",
        outline_color: "#000000",
        outline_width: 3,
      }),
    ).toEqual([]);
    const onBox = captionProblems({
      box: true,
      box_color: "#0F172A",
      line_color: "#FFFFFF",
      word_color: "#1E3A8A",
    });
    expect(onBox.map((one) => one.field)).toEqual(["word_color"]);
    expect(onBox[0]!.message).toMatch(/on the box/);
  });

  it("checks a kit's text on its background and its main colour as a highlight", () => {
    const problems = kitColorProblems({
      primary: "#1E3A8A",
      background: "#0F172A",
      text: "#334155",
    });
    expect(problems.map((one) => one.field)).toEqual(["primary", "text", "primary"]);
    expect(
      kitColorProblems({ primary: "#2563EB", background: "#FFFFFF", text: "#111111" }),
    ).toEqual([]);
  });
});
