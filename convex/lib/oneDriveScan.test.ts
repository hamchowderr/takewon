import { describe, expect, test } from "vitest";
import type { OneDriveItem } from "./oneDrive";
import { libraryCheck, mediaFolders, newTally, tallyItems } from "./oneDriveScan";

// Counting a OneDrive listing into the folders that hold media.

const rootItem: OneDriveItem = { id: "root", name: "root", folder: {}, root: {} };

function folder(id: string, name: string, parentId: string): OneDriveItem {
  return { id, name, folder: {}, parentReference: { id: parentId } };
}

function video(id: string, parentId: string, hash: string): OneDriveItem {
  return {
    id,
    name: `${id}.mp4`,
    size: 10,
    file: { hashes: { quickXorHash: hash } },
    parentReference: { id: parentId, path: "/drive/root:" },
  };
}

const nothingIn = () => false;

describe("libraryCheck", () => {
  const inLibrary = libraryCheck({ files: ["v1:h1"], hashes: ["h1", "h2"] });
  const picked = (itemId: string, contentHash: string) =>
    inLibrary({ itemId, contentHash } as Parameters<typeof inLibrary>[0]);

  test("the same file is in", () => expect(picked("v1", "h1")).toBe(true));
  test("the same contents elsewhere are in", () => expect(picked("v9", "h2")).toBe(true));
  test("new contents are not", () => expect(picked("v1", "h3")).toBe(false));
  test("a file without a hash is matched only by itself", () => {
    expect(
      libraryCheck({ files: [], hashes: [""] })({ itemId: "v", contentHash: "" } as never),
    ).toBe(false);
  });
});

describe("tallyItems and mediaFolders", () => {
  test("counts media per folder and pieces paths together across pages", () => {
    const tally = newTally();
    tallyItems(
      tally,
      [video("v1", "day1", "h1"), video("v2", "day1", "h2")],
      (file) => file.contentHash === "h1",
    );
    tallyItems(
      tally,
      [
        rootItem,
        folder("raw", "Raw", "root"),
        folder("day1", "Day 1", "raw"),
        video("v3", "root", "h3"),
      ],
      nothingIn,
    );
    expect(mediaFolders(tally, ["root"])).toEqual([
      { folderId: "day1", path: "/Raw/Day 1", name: "Day 1", files: 2, fresh: 1, watched: false },
      { folderId: "root", path: "/", name: "OneDrive", files: 1, fresh: 1, watched: true },
    ]);
  });

  test("skips deleted folders and packages, and files that are not media", () => {
    const tally = newTally();
    tallyItems(
      tally,
      [
        { ...folder("gone", "Gone", "root"), deleted: {} },
        { ...folder("book", "Notebook", "root"), package: {} },
        { ...video("doc", "root", "h"), name: "notes.txt" },
      ],
      nothingIn,
    );
    expect(tally.folders.size).toBe(0);
    expect(mediaFolders(tally, [])).toEqual([]);
  });

  test("folders with as many files go by path", () => {
    const tally = newTally();
    tallyItems(
      tally,
      [
        rootItem,
        folder("b", "B", "root"),
        folder("a", "A", "root"),
        video("1", "b", "x"),
        video("2", "a", "y"),
      ],
      nothingIn,
    );
    expect(mediaFolders(tally, []).map((one) => one.path)).toEqual(["/A", "/B"]);
  });
});
