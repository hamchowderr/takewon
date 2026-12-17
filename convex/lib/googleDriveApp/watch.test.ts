import { expect, test } from "vitest";
import { addedTo } from "./watch";

const file = (id: string, parents: string[]) => ({
  id,
  name: `${id}.mp4`,
  mimeType: "video/mp4",
  size: "10",
  parents,
});

test("only files added to a watched folder are imported", () => {
  const found = addedTo(new Set(["f1"]), {
    changes: [
      { fileId: "a", file: file("a", ["f1"]) },
      { fileId: "b", file: file("b", ["f2"]) },
      { fileId: "c", removed: true, file: file("c", ["f1"]) },
      { fileId: "d" },
      { fileId: "e", file: { ...file("e", ["f1"]), mimeType: "application/pdf" } },
    ],
  });
  expect(found.map((one) => one.fileId)).toEqual(["a"]);
  expect(addedTo(new Set(["f1"]), {})).toEqual([]);
});
