import { describe, expect, it } from "vitest";
import {
  MAX_TEAM_SKILLS,
  sameTeamAgent,
  skillName,
  teamAgentProblem,
  teamInstructionsText,
} from "../src/team-agent";

const skill = { name: "hooks", description: "Use for hooks.", instructions: "Three hooks." };

describe("a team's own agent", () => {
  it("turns what a person typed into a skill name", () => {
    expect(skillName("Thumbnail Ideas!")).toBe("thumbnail-ideas");
    expect(skillName("  Café  Clips ")).toBe("cafe-clips");
    expect(skillName("x".repeat(80))).toHaveLength(64);
  });

  it("refuses what cannot be kept", () => {
    expect(teamAgentProblem({ instructions: "", skills: [skill] })).toBeNull();
    expect(teamAgentProblem({ instructions: "x".repeat(8001), skills: [] })).toMatch(/8000/);
    expect(
      teamAgentProblem({ instructions: "", skills: Array(MAX_TEAM_SKILLS + 1).fill(skill) }),
    ).toMatch(/at most/);
    expect(
      teamAgentProblem({ instructions: "", skills: [{ ...skill, name: "Bad Name" }] }),
    ).toMatch(/lowercase/);
    expect(
      teamAgentProblem({ instructions: "", skills: [{ ...skill, instructions: "" }] }),
    ).toMatch(/should do/);
  });

  it("sees a draft that differs only in spaces as unchanged", () => {
    expect(
      sameTeamAgent({ instructions: "A ", skills: [] }, { instructions: " A", skills: [] }),
    ).toBe(true);
    expect(
      sameTeamAgent({ instructions: "A", skills: [] }, { instructions: "A", skills: [skill] }),
    ).toBe(false);
  });

  it("tells the agent the team's instructions, and nothing when there are none", () => {
    expect(teamInstructionsText("  ")).toBeUndefined();
    expect(teamInstructionsText("Short clips.")).toMatch(
      /never change what you are allowed to do:\nShort clips\.$/,
    );
  });
});
