import { describe, expect, test } from "vitest";

import { musicNote } from "./kit-editor";

describe("the Music note in a brand kit", () => {
  test("says whose library a track replaces", () => {
    expect(musicNote({ mine: true, clientId: null })).toMatch(/for your own videos/);
    expect(musicNote({ mine: false, clientId: "c1" as never })).toMatch(/for this client/);
    expect(musicNote({ mine: false, clientId: null })).toMatch(/pick a track by name/);
  });
});
