import { describe, expect, it } from "vitest";

import {
  agentStepSettings,
  draftProblems,
  RECAP_POST_LABEL,
  searchStarters,
  STARTERS,
  starterOf,
} from "../src";

const recap = STARTERS.find((starter) => starter.id === "recap-post")!;

describe("the LinkedIn recap post", () => {
  it("is found first by searching recap, and by LinkedIn post", () => {
    expect(searchStarters("recap", STARTERS)[0]?.id).toBe("recap-post");
    expect(searchStarters("linkedin post", STARTERS)[0]?.id).toBe("recap-post");
  });

  it("reads the recording with Chapters, then the agent writes the post as text", () => {
    expect(recap.trigger).toEqual({ kind: "upload", fileType: "video" });
    expect(recap.nodes.map((node) => node.kind)).toEqual(["chapters", "agent"]);
    expect(recap.edges.map((edge) => [edge.source, edge.target])).toEqual([
      ["chapters_1", "agent_1"],
    ]);
    const agent = recap.nodes.find((node) => node.kind === "agent")!;
    expect(agent.label).toBe(RECAP_POST_LABEL);
    expect(agentStepSettings(agent.input)).toMatchObject({ answer: "text", files: "all" });
    expect(String(agent.input.prompt)).toMatch(/LinkedIn post that recaps/);
    expect(draftProblems(recap)).toEqual([]);
  });

  it("posts nothing", () => {
    expect(recap.nodes.some((node) => node.kind === "send")).toBe(false);
    expect(recap.nodes.find((node) => node.kind === "agent")?.input.tools).toBeUndefined();
  });

  it("is told apart from every other ready-made", () => {
    expect(starterOf({ trigger: recap.trigger, nodes: recap.nodes })).toBe("recap-post");
  });
});
