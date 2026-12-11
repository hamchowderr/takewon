import { describe, expect, test } from "vitest";

import { bringInSummary, folderCount, parentOf, plural } from "./cloud-folders";

describe("the cloud folder list", () => {
  test("says how many files a folder holds and how many are new", () => {
    expect(folderCount({ watched: true, files: 9, fresh: 9 })).toBe("Watching");
    expect(folderCount({ watched: false, files: null, fresh: 0 })).toBe("");
    expect(folderCount({ watched: false, files: 1, fresh: 1 })).toBe("1 file");
    expect(folderCount({ watched: false, files: 12, fresh: 0 })).toBe("All in the Library");
    expect(folderCount({ watched: false, files: 1200, fresh: 3 })).toBe("3 new of 1,200");
  });

  test("sums up a Bring In in one sentence", () => {
    expect(bringInSummary(2, 14, 0)).toBe("14 files on the way to the Library");
    expect(bringInSummary(1, 0, 0)).toBe("Watching 1 folder");
    expect(bringInSummary(1, 3, 2)).toBe(
      "3 files on the way to the Library, stopped watching 2 folders",
    );
    expect(bringInSummary(0, 0, 1)).toBe("Stopped watching 1 folder");
  });

  test("names a file's folder", () => {
    expect(parentOf("/Raw footage/Day 1/clip.mp4")).toBe("/Raw footage/Day 1");
    expect(parentOf("/clip.mp4")).toBe("/");
    expect(plural(2, "folder")).toBe("2 folders");
  });
});
