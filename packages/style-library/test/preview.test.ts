import { describe, expect, it } from "vitest";

import { BUILTIN_PIECES } from "../src/builtin/pieces";
import { builtinEntry } from "../src/library";
import { PREVIEW_SECONDS, previewCutRequest, previewFrom, previewPlan } from "../src/preview";
import type { StyleEntry } from "../src/types";

const VIDEO = "https://files.example/cut.mp4";

function entry(id: string): StyleEntry {
  const found = builtinEntry(id);
  if (!found) throw new Error(`no ${id}`);
  return found;
}

describe("previews", () => {
  it("fill a built-in piece's words with sample ones and keep it inside the short copy", () => {
    const plan = previewPlan(entry("builtin:piece/stat"), VIDEO);
    expect(plan).toMatchObject({ ok: true, input: { video_url: VIDEO } });
    if (!plan.ok) return;
    const [piece] = plan.input.pieces as { start: number; duration: number; title: string }[];
    expect(piece).toMatchObject({ type: "stat", title: "40%" });
    expect(piece.start + piece.duration).toBeLessThanOrEqual(PREVIEW_SECONDS);
  });

  it("draw outlines, camera moves and sounds the way the toolkit takes them", () => {
    const outline = previewPlan(entry("builtin:piece/outline-sketch"), VIDEO);
    expect(outline.ok && outline.input.outlines).toEqual([
      expect.objectContaining({ style: "sketch", start: 0.6 }),
    ]);
    const move = previewPlan(entry("builtin:camera_move/dolly"), VIDEO);
    expect(move.ok && move.input.zooms).toEqual([expect.objectContaining({ style: "dolly" })]);
    const sound = previewPlan(entry("builtin:sound/whoosh"), VIDEO);
    expect(sound.ok && sound.input.sounds).toEqual([{ sound: "whoosh", at: 0.6 }]);
  });

  it("send a block with sample words for its fields that have no default", () => {
    const block: StyleEntry = {
      ...entry("builtin:piece/lower_third"),
      id: "saved:tag",
      body: {
        toolkit: { type: "block" },
        place: "bottom",
        seconds: 3,
        sound: null,
        inputs: ["title"],
        block: {
          html: "<div>{{name}} {{#points}}{{item}}{{/points}}</div>",
          fields: [
            { name: "name", kind: "text" },
            { name: "points", kind: "items" },
            { name: "color", kind: "color", default: "#ffffff" },
          ],
        },
      },
    };
    const plan = previewPlan(block, VIDEO);
    expect(plan.ok && plan.input.pieces).toEqual([
      expect.objectContaining({
        type: "block",
        fields: { name: "Ana Silva", points: ["Plan it", "Film it", "Post it"] },
      }),
    ]);
  });

  it("say why when an effect needs pictures or its kind has no preview yet", () => {
    const pictures = BUILTIN_PIECES.filter((one) => {
      const inputs = (one.body.inputs as string[] | undefined) ?? [];
      return inputs.includes("images") || inputs.includes("logo");
    });
    expect(pictures.length).toBeGreaterThan(0);
    for (const one of pictures) {
      expect(previewPlan(one, VIDEO)).toMatchObject({ ok: false });
    }
    expect(previewPlan(entry("builtin:caption_look/highlight"), VIDEO)).toMatchObject({
      ok: false,
      reason: expect.stringContaining("not ready yet"),
    });
  });

  it("cut from a little way in, and from the start of a short video", () => {
    expect(previewFrom(5)).toBe(0);
    expect(previewFrom(60)).toBe(12);
    expect(previewFrom(9)).toBe(1.8);
    const cut = previewCutRequest(VIDEO, 12);
    expect(JSON.stringify(cut)).toContain(`"argument":${PREVIEW_SECONDS}`);
  });
});
