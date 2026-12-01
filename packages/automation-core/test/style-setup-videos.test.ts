import { describe, expect, it } from "vitest";
import {
  captionColorOf,
  type LookProposal,
  paceOfExamples,
  proposalFromExamples,
  type StudiedExample,
  teamChangesOf,
} from "../src";

const FLAT = {
  shape: "vertical",
  fill: "crop",
  brightness: 0,
  contrast: 1,
  saturation: 1,
  warmth: 0,
} as LookProposal["frame"];

function example(over: Partial<LookProposal> = {}, name = "sample.mp4"): StudiedExample {
  return { name, look: { frame: FLAT, captions: null, shotSeconds: null, notes: "", ...over } };
}

describe("pace from example videos", () => {
  it("goes by the middle shot length: 2.5 seconds or less is fast, over 6 is slow", () => {
    expect(paceOfExamples([example({ shotSeconds: 1.8 })])).toBe("fast");
    expect(paceOfExamples([example({ shotSeconds: 2.5 })])).toBe("fast");
    expect(paceOfExamples([example({ shotSeconds: 4 })])).toBe("medium");
    expect(paceOfExamples([example({ shotSeconds: 6 })])).toBe("medium");
    expect(paceOfExamples([example({ shotSeconds: 9 })])).toBe("slow");
    // One slow outlier among three does not make the edit slow.
    expect(
      paceOfExamples([
        example({ shotSeconds: 2 }),
        example({ shotSeconds: 2.2 }),
        example({ shotSeconds: 30 }),
      ]),
    ).toBe("fast");
  });

  it("says nothing when no cuts were found", () => {
    expect(paceOfExamples([example(), example({ shotSeconds: 0 })])).toBeNull();
  });
});

describe("main colour from example videos", () => {
  it("takes the picked-out word's colour, then the line's, then the box's", () => {
    expect(
      captionColorOf([example({ captions: { word_color: "#E4572E", line_color: "#FFFFFF" } })]),
    ).toBe("#e4572e");
    expect(
      captionColorOf([example({ captions: { word_color: "#FFFFFF", line_color: "#0F9D58" } })]),
    ).toBe("#0f9d58");
    expect(
      captionColorOf([
        example({ captions: { line_color: "#FFFFFF", box: true, box_color: "#5B3DF5" } }),
      ]),
    ).toBe("#5b3df5");
  });

  it("skips white, black and grey, and videos without captions", () => {
    expect(
      captionColorOf([
        example(),
        example({
          captions: { word_color: "#FFFFFF", line_color: "#000000", outline_color: "#E4572E" },
        }),
        example({ captions: { word_color: "#808080" } }),
      ]),
    ).toBeNull();
    // A box colour counts only when the captions sit on a box.
    expect(captionColorOf([example({ captions: { box_color: "#5B3DF5" } })])).toBeNull();
  });
});

describe("a style board from example videos", () => {
  it("takes the captions, colour and pace from the videos and says so", () => {
    const captions = {
      style: "word_by_word",
      font_size: 120,
      word_color: "#E4572E",
      line_color: "#FFFFFF",
      position: "middle_center",
    } as const;
    const board = proposalFromExamples([
      example({ shotSeconds: 4 }, "no captions.mp4"),
      example({ captions, shotSeconds: 2 }, "captioned.mp4"),
    ]);
    expect(board.caption).toEqual(captions);
    expect(board.colors.primary).toBe("#e4572e");
    expect(board.motion.busy).toBe("medium");
    expect(board.sources).toMatchObject({
      colors: "videos",
      caption: "videos",
      motion: "videos",
      fonts: "default",
    });
    // Saving it changes the team's brand colour and caption style like any other board.
    const changes = teamChangesOf(board);
    expect(changes.brand.color).toBe("#E4572E");
    expect(changes.captionStyle.look).toEqual(captions);
  });

  it("picks bold motion for fast cutting or punchy pictures, calm for slow cutting", () => {
    expect(proposalFromExamples([example({ shotSeconds: 1.5 })]).motion).toMatchObject({
      preset: "bold-hook",
      busy: "busy",
    });
    expect(
      proposalFromExamples([example({ frame: { ...FLAT, contrast: 1.3 }, shotSeconds: 4 })]).motion,
    ).toMatchObject({ preset: "bold-hook", busy: "medium" });
    expect(proposalFromExamples([example({ shotSeconds: 10 })]).motion).toMatchObject({
      preset: "calm-creator",
      busy: "light",
    });
  });

  it("falls back to Takewon's choices where the videos say nothing", () => {
    const board = proposalFromExamples([example()]);
    expect(board.colors.primary).toBe("#5b3df5");
    expect(board.motion.preset).toBe("clean-talking-head");
    expect(board.caption.word_color).toBe("#5B3DF5");
    expect(board.sources).toMatchObject({
      colors: "default",
      caption: "default",
      motion: "default",
    });
  });
});
