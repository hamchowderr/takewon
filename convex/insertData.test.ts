import { describe, expect, it } from "vitest";
import { firstFileAnswer } from "./insertData";

describe("firstFileAnswer", () => {
  it("takes the first file's answer without its file", () => {
    expect(firstFileAnswer({ files: [{ file: "a.mp4", title: "A" }, { title: "B" }] })).toEqual({
      title: "A",
    });
  });

  it("keeps an answer that is not per file", () => {
    expect(firstFileAnswer({ title: "A" })).toEqual({ title: "A" });
    expect(firstFileAnswer({ files: [] })).toEqual({ files: [] });
  });
});
