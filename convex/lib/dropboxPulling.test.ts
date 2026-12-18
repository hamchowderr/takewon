import { describe, expect, it } from "vitest";
import { askedPath } from "./dropboxPulling";

describe("askedPath", () => {
  it("reads the whole Dropbox as an empty path", () => {
    expect(askedPath("/")).toBe("");
  });

  it("drops trailing slashes", () => {
    expect(askedPath("/Videos//")).toBe("/Videos");
  });

  it("skips anything that is not a path", () => {
    expect(askedPath("Videos")).toBeNull();
  });
});
