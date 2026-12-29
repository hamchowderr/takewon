import { describe, expect, it } from "vitest";

import { draftProblems, momentSettings, nodesForPlatform, searchStarters, STARTERS } from "../src";

const CLIP_STARTERS = ["social-clips", "clips-follow-speaker", "clips-from-episode"];
const byId = (id: string) => STARTERS.find((starter) => starter.id === id)!;

describe("the clip ready-mades", () => {
  it("pick each video's 5 best moments, with a count and length the team can change", () => {
    for (const id of CLIP_STARTERS) {
      const starter = byId(id);
      const moments = starter.nodes.filter((node) => node.kind === "moments");
      expect(moments).toHaveLength(1);
      expect(starter.nodes.some((node) => node.kind === "clips")).toBe(false);
      const settings = momentSettings(moments[0].input);
      expect(settings.count).toBe(5);
      expect(settings.minSeconds).toBeLessThan(settings.maxSeconds);
      // A follow-on is told which automation it waits for when it is made.
      expect(draftProblems(starter).filter((problem) => problem.nodeId !== null)).toEqual([]);
    }
  });

  it("are found by searching for best moments", () => {
    const found = searchStarters("best moments", STARTERS).map((starter) => starter.id);
    for (const id of CLIP_STARTERS) expect(found).toContain(id);
  });

  it("make their clips for the platform the team picked first", () => {
    for (const id of CLIP_STARTERS) {
      const nodes = nodesForPlatform(byId(id).nodes, "TikTok");
      expect(nodes.find((node) => node.kind === "moments")?.input).toMatchObject({
        platform: "TikTok",
        count: 5,
      });
    }
  });
});
