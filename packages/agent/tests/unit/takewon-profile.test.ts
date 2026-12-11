import { describe, expect, it } from "vitest";
import { FULL_FEATURES, resolveFeatures } from "../../src/mastra/lib/features";
import { agentProfile } from "../../src/mastra/takewon/profile";

/**
 * Settings → Agent tells a team what its agent can do from this profile, so it must say
 * exactly what the agent is built with: nothing the server switched off, nothing it lacks.
 */
describe("what the agent tells the dashboard it has", () => {
  it("lists every piece of the full kit", () => {
    const profile = agentProfile(resolveFeatures(FULL_FEATURES, { dolt: true }), {
      defaultModel: "anthropic/claude-sonnet-5-5",
      studio: true,
    });
    expect(profile).toEqual({
      defaultModel: "anthropic/claude-sonnet-5-5",
      webSearch: true,
      browser: "viewer",
      helpers: ["Research", "Writer", "Review", "Code", "Data"],
      pictures: true,
      knowledge: true,
      threads: true,
      sandbox: true,
      studio: true,
      builtInSkills: [],
    });
  });

  it("lists Takewon's own skills, the same for every team", async () => {
    const { builtInSkillSummaries } = await import("../../src/mastra/lib/agent-skills");
    const skills = builtInSkillSummaries();
    expect(skills.map((s) => s.name)).toEqual([
      "ffmpeg-audio-edits",
      "ffmpeg-video-edits",
      "team-ffmpeg-steps",
    ]);
    for (const skill of skills) expect(skill.description.length).toBeGreaterThan(20);
    const profile = agentProfile(resolveFeatures(FULL_FEATURES, { dolt: true }), {
      defaultModel: "x/y",
      studio: false,
      builtInSkills: skills,
    });
    expect(profile.builtInSkills).toBe(skills);
  });

  it("leaves out what the server switched off or cannot back", () => {
    // The hosted image: no sandbox, no browser, no Firecrawl key, no Dolt.
    const profile = agentProfile(
      resolveFeatures(
        {
          ...FULL_FEATURES,
          sandbox: false,
          browser: false,
          firecrawl: false,
          generateImage: false,
        },
        { dolt: false },
      ),
      { defaultModel: "anthropic/claude-sonnet-4-6", studio: false },
    );
    expect(profile.browser).toBe(false);
    expect(profile.webSearch).toBe(false);
    expect(profile.sandbox).toBe(false);
    expect(profile.pictures).toBe(false);
    expect(profile.studio).toBe(false);
    // Code needs the sandbox, Research a way to read the web, Data needs Dolt.
    expect(profile.helpers).toEqual(["Writer", "Review"]);
  });
});
