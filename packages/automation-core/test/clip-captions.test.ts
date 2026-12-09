import { getStep } from "@takewon/step-catalog";
import { describe, expect, it } from "vitest";

import {
  type AutomationEdge,
  type AutomationNode,
  CAPTION_STEP,
  captionedInClips,
  clipRequest,
  FOLLOW_SPEAKER_STEP,
  followSize,
  STARTERS,
} from "../src";

const at = { x: 0, y: 0 };
const clips: AutomationNode = {
  id: "clips",
  kind: "clips",
  input: { platform: "TikTok" },
  position: at,
};
const follow: AutomationNode = {
  id: "follow_1",
  kind: "step",
  stepId: FOLLOW_SPEAKER_STEP,
  input: {},
  position: at,
};
const caption = (off = false): AutomationNode => ({
  id: "caption_1",
  kind: "step",
  stepId: CAPTION_STEP,
  input: {},
  position: at,
  ...(off ? { off: true } : {}),
});
const other: AutomationNode = {
  id: "thumb",
  kind: "step",
  stepId: "video-thumbnail",
  input: {},
  position: at,
};
const line = (source: string, target: string, branch?: string): AutomationEdge => ({
  id: `${source}>${target}`,
  source,
  target,
  ...(branch ? { branch } : {}),
});

describe("captionedInClips", () => {
  it("finds Caption video right after the clips", () => {
    const found = captionedInClips("clips", [clips, caption()], [line("clips", "caption_1")]);
    expect(found?.caption.id).toBe("caption_1");
    expect(found?.follow).toBeNull();
  });

  it("finds Caption video after the Follow the speaker the clips do", () => {
    const found = captionedInClips(
      "clips",
      [clips, follow, caption()],
      [line("clips", "follow_1"), line("follow_1", "caption_1")],
    );
    expect(found?.caption.id).toBe("caption_1");
    expect(found?.follow?.id).toBe("follow_1");
  });

  it("covers both ready-mades that end with Caption video", () => {
    for (const id of ["social-clips", "clips-follow-speaker"]) {
      const starter = STARTERS.find((s) => s.id === id)!;
      expect(captionedInClips("clips", starter.nodes, starter.edges)).not.toBeNull();
    }
  });

  it("leaves Caption video to work alone when it is off, has a failure way, takes other files, or the clips go elsewhere too", () => {
    expect(
      captionedInClips("clips", [clips, caption(true)], [line("clips", "caption_1")]),
    ).toBeNull();
    expect(
      captionedInClips(
        "clips",
        [clips, caption(), other],
        [line("clips", "caption_1"), line("caption_1", "thumb", "failed")],
      ),
    ).toBeNull();
    expect(
      captionedInClips(
        "clips",
        [clips, caption(), other],
        [line("clips", "caption_1"), line("thumb", "caption_1")],
      ),
    ).toBeNull();
    expect(
      captionedInClips(
        "clips",
        [clips, caption(), other],
        [line("clips", "caption_1"), line("clips", "thumb")],
      ),
    ).toBeNull();
  });
});

describe("followSize", () => {
  it("works out the picture size as the toolkit does", () => {
    expect(followSize("9:16", undefined)).toEqual({ width: 1080, height: 1920 });
    expect(followSize("1:1", 720)).toEqual({ width: 720, height: 720 });
    expect(followSize("4:5", 1081)).toEqual({ width: 1080, height: 1350 });
    expect(followSize("original", 1080)).toBeNull();
  });
});

describe("clipRequest with captions", () => {
  it("burns the caption file in the same save, in a request the toolkit accepts", () => {
    const request = clipRequest(
      "https://files.example.com/a.mp4",
      { start: 3, seconds: 9 },
      "9:16",
      undefined,
      "https://files.example.com/a.ass",
    ) as { filters: { filter: string }[] };
    expect(request.filters.at(-1)?.filter).toMatch(
      /ass='https:\/\/files\.example\.com\/a\.ass',setsar=1\[v\]$/,
    );
    expect(() => getStep("ffmpeg-compose")!.input.strict().parse(request)).not.toThrow();
  });

  it("burns captions into a clip kept in its own shape", () => {
    const request = clipRequest(
      "https://files.example.com/a.mp4",
      { start: 3, seconds: 9 },
      "original",
      undefined,
      "https://files.example.com/a.ass",
    ) as { filters?: { filter: string }[] };
    expect(request.filters?.at(-1)?.filter).toContain("ass='https://files.example.com/a.ass'");
  });
});
