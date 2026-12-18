import { describe, expect, test } from "vitest";

import {
  describe as describeKeys,
  type FileEntry,
  leftBehindNote,
  sortRows,
  withDetails,
} from "./files-entries";

const file = (name: string, size: number, lastModified: number): FileEntry => ({
  key: `folder/${name}`,
  name,
  size,
  lastModified,
  kind: "video",
  uploadId: null,
  details: null,
  platform: null,
  usedAs: null,
});

const listing = {
  bucket: "b",
  next: null,
  folders: [
    { key: "folder/b/", name: "b" },
    { key: "folder/a/", name: "a" },
  ],
  files: [file("clip 10.mp4", 300, 1), file("clip 2.mp4", 100, 3), file("intro.mp4", 200, 2)],
};

describe("the rows of a folder", () => {
  test("sorts by name in number order, folders first", () => {
    const rows = sortRows(listing, "", { by: "name", down: false });
    expect(rows.folders.map((f) => f.name)).toEqual(["a", "b"]);
    expect(rows.files.map((f) => f.name)).toEqual(["clip 2.mp4", "clip 10.mp4", "intro.mp4"]);
  });

  test("sorts files by size or date, largest or newest first when down", () => {
    expect(sortRows(listing, "", { by: "size", down: true }).files.map((f) => f.size)).toEqual([
      300, 200, 100,
    ]);
    expect(
      sortRows(listing, "", { by: "changed", down: false }).files.map((f) => f.lastModified),
    ).toEqual([1, 2, 3]);
  });

  test("keeps only the names that match the search, ignoring case", () => {
    const rows = sortRows(listing, " CLIP ", { by: "name", down: false });
    expect(rows.folders).toEqual([]);
    expect(rows.files).toHaveLength(2);
  });

  test("is empty before the folder is read", () => {
    expect(sortRows(null, "", { by: "name", down: false })).toEqual({ folders: [], files: [] });
  });
});

describe("what a change says", () => {
  test("names one entry and counts several", () => {
    expect(describeKeys(["folder/clip.mp4"])).toBe('"clip.mp4"');
    expect(describeKeys(["a", "b", "c"])).toBe("3 items");
  });

  test("mentions old copies only when some were left", () => {
    expect(leftBehindNote(0)).toBe("");
    expect(leftBehindNote(2)).toContain("2 of the old copies");
  });
});

describe("file details", () => {
  const details = { durationSeconds: 3 } as unknown as NonNullable<FileEntry["details"]>;

  test("fill in from the upload, or from the key for files from elsewhere", () => {
    const viaApp = { ...file("a.mp4", 1, 1), uploadId: "u1" as FileEntry["uploadId"] };
    const outside = file("b.mp4", 1, 1);
    const filled = withDetails(
      { ...listing, files: [viaApp, outside] },
      [{ _id: "u1", details }],
      [{ key: outside.key, details }],
    );
    expect(filled?.files.map((f) => f.details)).toEqual([details, details]);
  });

  test("are left empty until read, and nothing shows before the folder is read", () => {
    expect(withDetails(listing, undefined, undefined)?.files[0].details).toBeNull();
    expect(withDetails(null, [], [])).toBeNull();
  });
});
