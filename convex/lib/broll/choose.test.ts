import { describe, expect, it } from "vitest";
import { stockFootage } from "./choose";

const hit = (id: string, thumbnail: string) => ({
  id,
  url: `https://v/${id}.mp4`,
  thumbnail,
  page: `https://p/${id}`,
  by: "Ana",
  title: "Sea",
  duration: 8,
  width: 1920,
  height: 1080,
});

describe("stockFootage", () => {
  it("scores each hit by its still, with the site's credit", () => {
    const stills = new Map([["t1", [1, 2]]]);
    expect(stockFootage([hit("pexels:1", "t1")], [3, 4], stills)).toEqual([
      {
        kind: "stock",
        url: "https://v/pexels:1.mp4",
        ref: "pexels:1",
        title: "Sea",
        duration: 8,
        bestAt: 4,
        score: 11,
        credit: { site: "Pexels", page: "https://p/pexels:1", by: "Ana" },
      },
    ]);
  });

  it("leaves out hits without a still, and everything without the moment's words", () => {
    const stills = new Map([["t1", [1]]]);
    expect(stockFootage([hit("pixabay:2", "missing")], [1], stills)).toEqual([]);
    expect(stockFootage([hit("pixabay:1", "t1")], undefined, stills)).toEqual([]);
  });

  it("names an unknown site by its id", () => {
    const stills = new Map([["t1", [1]]]);
    expect(stockFootage([hit("other:1", "t1")], [1], stills)[0].credit).toEqual({
      site: "other",
      page: "https://p/other:1",
      by: "Ana",
    });
  });
});
