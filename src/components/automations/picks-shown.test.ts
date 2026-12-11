import { describe, expect, test } from "vitest";

import { hasPicks } from "./picks-panel";

const step = (fields: Record<string, unknown>) => ({ status: "done", ...fields }) as never;

describe("which steps show picks", () => {
  test("each kind shows once it has picked something", () => {
    expect(hasPicks("moments", step({ moments: [{}] }))).toBe(true);
    expect(hasPicks("moments", step({ moments: [] }))).toBe(false);
    expect(hasPicks("chapters", step({ chapters: [{}] }))).toBe(true);
    expect(hasPicks("broll", step({ cutaways: [{}] }))).toBe(true);
    expect(hasPicks("cleanup", step({ cleaned: [{}] }))).toBe(true);
    expect(hasPicks("footage-check", step({ footage: { files: [{}] } }))).toBe(true);
    expect(hasPicks("footage-check", step({ footage: { files: [] } }))).toBe(false);
  });

  test("subtitles show only when the step is done", () => {
    expect(hasPicks("subtitles", step({ subtitles: [{}] }))).toBe(true);
    expect(hasPicks("subtitles", step({ status: "running", subtitles: [{}] }))).toBe(false);
  });

  test("any step with disclosures shows them; other steps show nothing", () => {
    expect(hasPicks("captions" as never, step({ disclosures: [{}] }))).toBe(true);
    expect(hasPicks("captions" as never, step({}))).toBe(false);
  });
});
