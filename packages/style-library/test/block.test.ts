import { videoMotion } from "@takewon/step-catalog";
import { describe, expect, it } from "vitest";

import { blockOf, blockPiece, missingBlockFields } from "../src/block";
import { BUILTIN_PIECES } from "../src/builtin/pieces";
import type { StyleEntry } from "../src/types";

const tag: StyleEntry = {
  id: "saved:tag",
  kind: "piece",
  name: "Name Tag",
  summary: "A name on a rounded tag.",
  whenToUse: "The first time someone speaks.",
  whenNotTo: "When they are already known.",
  tags: ["name"],
  owner: { level: "team", organizationId: "org1" },
  preview: null,
  status: "approved",
  version: 2,
  body: {
    toolkit: { type: "block" },
    place: "bottom",
    seconds: 3.5,
    sound: "pop",
    inputs: ["title", "subtitle"],
    block: {
      html: "<style>.t{background:{{color}}}</style><div class='t'>{{name}}<small>{{role}}</small></div>",
      fields: [
        { name: "name", kind: "text" },
        { name: "role", kind: "text", optional: true },
        { name: "color", kind: "color", default: "#46e5b7" },
      ],
    },
  },
};

describe("blocks", () => {
  it("tell an entry that is a block from one the toolkit draws itself", () => {
    expect(blockOf(tag)?.html).toContain("{{name}}");
    for (const entry of BUILTIN_PIECES) expect(blockOf(entry)).toBeNull();
  });

  it("list the fields that have no value and no default", () => {
    const block = blockOf(tag);
    if (!block) throw new Error("no block");
    expect(missingBlockFields(block, {})).toEqual(["name"]);
    expect(missingBlockFields(block, { name: "Ana" })).toEqual([]);
    expect(missingBlockFields(block, { name: "" })).toEqual(["name"]);
  });

  it("make the piece the toolkit draws, with the entry's name, length and sound", () => {
    const piece = blockPiece(tag, { start: 2, fields: { name: "Ana Silva" }, layer: "behind" });
    expect(piece).toMatchObject({
      type: "block",
      start: 2,
      layer: "behind",
      fields: { name: "Ana Silva" },
      block: { name: "Name Tag", seconds: 3.5, sound: "pop" },
    });
    expect(piece).not.toHaveProperty("sound");
    expect(blockPiece(tag, { start: 0, fields: { name: "A" }, sound: null }).sound).toBeNull();
    // What the step sends passes the step's own check.
    const sent = videoMotion.input.parse({ video_url: "https://x.example/a.mp4", pieces: [piece] });
    expect(sent.pieces[0]).toMatchObject({ type: "block", fields: { name: "Ana Silva" } });
  });

  it("refuse an entry with no block or a missing field", () => {
    const builtin = BUILTIN_PIECES[0];
    if (!builtin) throw new Error("no pieces");
    expect(() => blockPiece(builtin, { start: 0 })).toThrow("is not a block");
    expect(() => blockPiece(tag, { start: 0 })).toThrow("Name Tag needs its name");
  });

  it("are refused by the step when a field holds something other than words, numbers or a list", () => {
    const piece = blockPiece(tag, { start: 0, fields: { name: "A" } });
    const bad = { ...piece, fields: { name: { nested: true } } };
    expect(() =>
      videoMotion.input.parse({ video_url: "https://x.example/a.mp4", pieces: [bad] }),
    ).toThrow();
  });
});
