import { describe, expect, it } from "vitest";

import { searchStarters, STARTERS } from "../src";

const names = (query: string) => searchStarters(query, STARTERS).map((starter) => starter.name);

describe("searching the ready-mades", () => {
  it("finds one by any word, those matching more words first", () => {
    const found = names("podcast clips");
    expect(found.slice(0, 3).sort()).toEqual([
      "Best Clips That Follow The Speaker",
      "Clips From The Episode",
      "Clips That Follow The Speaker",
    ]);
    // Either word alone still finds the rest.
    expect(found).toEqual(
      expect.arrayContaining(["Podcast Master And Transcript", "Clips For Social"]),
    );
  });

  it("finds the ones that pick best moments by the step they use", () => {
    const found = names("best moments");
    for (const name of ["Coaching Session Pack", "Old Talk To Posts", "Webinar Highlights"]) {
      expect(found).toContain(name);
    }
  });

  it("finds a lesson, a panel, a webinar and a Zoom recording by what people call them", () => {
    expect(names("lesson")[0]).toBe("Lesson Chapters");
    expect(names("lessons")[0]).toBe("Lesson Chapters");
    expect(names("panel")).toEqual(expect.arrayContaining(["Webinar Highlights"]));
    expect(names("webinar")[0]).toMatch(/Webinar/);
    // A meeting recording comes before a picture that zooms.
    const zoom = names("zoom");
    expect(zoom.indexOf("Webinar Highlights")).toBeLessThan(
      zoom.indexOf("Spotify Canvas From Cover Art"),
    );
  });

  it("keeps the order given for an empty search, and finds nothing for nonsense", () => {
    expect(searchStarters("  ", STARTERS)).toEqual(STARTERS);
    expect(names("zzzz")).toEqual([]);
  });
});
