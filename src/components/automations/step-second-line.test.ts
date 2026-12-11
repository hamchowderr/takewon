import { describe, expect, test } from "vitest";

import { secondLine } from "./step-second-line";

const plain = {
  node: { kind: "captions" },
  ways: [] as string[],
  kindName: "Captions",
  missing: [] as string[],
  missingBrand: [],
  waitsFor: null,
};

describe("what a step tile says under its name", () => {
  test("says the kind of step when nothing else applies", () => {
    expect(secondLine(plain)).toBe("Captions");
  });

  test("a step turned off says so before anything else", () => {
    expect(secondLine({ ...plain, node: { kind: "captions", off: true }, note: "Done" })).toBe(
      "Turned off",
    );
  });

  test("a run's note comes next", () => {
    expect(secondLine({ ...plain, note: "Made 3 files", missing: ["Style"] })).toBe("Made 3 files");
  });

  test("a step that fanned out in a run counts its clips or files", () => {
    expect(secondLine({ ...plain, node: { kind: "clips" }, status: "done", jobCount: 4 })).toBe(
      "4 clips",
    );
    expect(secondLine({ ...plain, status: "running", jobCount: 2 })).toBe("2 files");
  });

  test("one job, a pending step or an If does not count", () => {
    expect(secondLine({ ...plain, status: "done", jobCount: 1 })).toBe("Captions");
    expect(secondLine({ ...plain, status: "pending", jobCount: 3 })).toBe("Captions");
    expect(secondLine({ ...plain, status: "done", jobCount: 3, ways: ["yes", "no"] })).toBe(
      "Captions",
    );
  });

  test("in the editor, a missing brand part comes before missing settings", () => {
    expect(secondLine({ ...plain, missingBrand: ["logo"], missing: ["Logo"] })).toBe(
      "Needs your logo",
    );
    expect(secondLine({ ...plain, missing: ["Style"] })).toBe("Needs settings");
  });

  test("a step that waits for a brand part says it is passed over", () => {
    expect(secondLine({ ...plain, waitsFor: "music" })).toBe(
      "Passed over until you add background music",
    );
  });
});
