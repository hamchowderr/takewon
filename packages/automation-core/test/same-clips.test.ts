import { describe, expect, it } from "vitest";
import { type AutomationEdge, type AutomationNode, outline, sameClipsNotes } from "../src";

const clips = (id: string, platform: string): AutomationNode => ({
  id,
  kind: "clips",
  input: { platform },
  position: { x: 0, y: 0 },
});
const step = (id: string, stepId: string, input = {}): AutomationNode => ({
  id,
  kind: "step",
  stepId,
  input,
  position: { x: 0, y: 0 },
});
const edge = (source: string, target: string): AutomationEdge => ({
  id: `${source}-${target}`,
  source,
  target,
});

/** One branch per platform after a clean step: Clips, then Follow the speaker, then captions. */
function perPlatform(platforms: string[], captionFor: (index: number) => object = () => ({})) {
  const nodes: AutomationNode[] = [step("clean", "media-clean")];
  const edges: AutomationEdge[] = [];
  platforms.forEach((platform, index) => {
    nodes.push(
      clips(`clips_${index}`, platform),
      step(`follow_${index}`, "video-reframe"),
      step(`cap_${index}`, "video-caption", captionFor(index)),
    );
    edges.push(
      edge("clean", `clips_${index}`),
      edge(`clips_${index}`, `follow_${index}`),
      edge(`follow_${index}`, `cap_${index}`),
    );
  });
  return { nodes, edges };
}

describe("branches that make the same files", () => {
  it("names TikTok, Reels and Shorts branches that cut and edit the same clips", () => {
    const { nodes, edges } = perPlatform(["TikTok", "Instagram Reels", "YouTube Shorts"]);
    const notes = sameClipsNotes(nodes, edges);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("TikTok, Instagram Reels and YouTube Shorts take the same clips");
    expect(notes[0]).toContain("clips_0, clips_1, clips_2");
  });

  it("puts the note in the outline the agent reads back", () => {
    const { nodes, edges } = perPlatform(["TikTok", "YouTube Shorts"]);
    const text = outline({ name: "Clips", trigger: { kind: "manual" }, nodes, edges });
    expect(text).toMatch(/^NOTE: TikTok and YouTube Shorts take the same clips/m);
  });

  it("leaves platforms whose clips differ in shape or length on their own branches", () => {
    const shapes = perPlatform(["TikTok", "Instagram feed"]);
    expect(sameClipsNotes(shapes.nodes, shapes.edges)).toEqual([]);
    const lengths = perPlatform(["Instagram Reels", "Facebook Reels"]);
    expect(sameClipsNotes(lengths.nodes, lengths.edges)).toEqual([]);
  });

  it("leaves branches whose later steps differ", () => {
    const { nodes, edges } = perPlatform(["TikTok", "YouTube Shorts"], (index) => ({
      style: index === 0 ? "karaoke" : "classic",
    }));
    expect(sameClipsNotes(nodes, edges)).toEqual([]);
  });

  it("leaves clips that start from different places", () => {
    const { nodes, edges } = perPlatform(["TikTok", "YouTube Shorts"]);
    nodes.push(step("other", "media-clean"));
    const moved = edges.map((each) =>
      each.target === "clips_1" ? { ...each, source: "other", id: "other-clips_1" } : each,
    );
    expect(sameClipsNotes(nodes, moved)).toEqual([]);
  });
});
