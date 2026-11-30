import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { addPerson, addTeam, backend } from "./test.setup";

// A team's own agent: a draft, numbered published versions, history and restore. Only
// the published version reaches the agent, and only owners and admins change it.

const SKILL = {
  name: "thumbnail-ideas",
  description: "Use when someone asks for thumbnail ideas.",
  instructions: "Give three ideas, each under ten words.",
};

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Example Studio");
  const owner = await addPerson(t, "Jordan Owner", [team], "owner");
  const member = await addPerson(t, "Maya Member", [team], "member");
  return { t, team, owner, member };
}

describe("a team's own agent", () => {
  test("starts from the team's house rules, with nothing published", async () => {
    const { team, owner } = await setUp();
    await owner.as.mutation(api.teamSettings.setAgent, {
      organizationId: team,
      agent: { model: null, houseRules: "Never all capitals.", platforms: [] },
    });
    const agent = await owner.as.query(api.teamAgent.get, { organizationId: team });
    expect(agent).toMatchObject({
      canEdit: true,
      published: null,
      hasDraft: false,
      content: { instructions: "Never all capitals.", skills: [] },
      versions: [],
    });
  });

  test("a draft does not reach the agent; publishing it does", async () => {
    const { team, owner, member } = await setUp();
    await owner.as.mutation(api.teamSettings.setAgent, {
      organizationId: team,
      agent: { model: null, houseRules: "Old house rule.", platforms: ["TikTok"] },
    });
    await owner.as.mutation(api.teamAgent.saveDraft, {
      organizationId: team,
      content: { instructions: "  Always say which clip is best.  ", skills: [SKILL] },
    });
    let brief = await member.as.query(api.teamSettings.agentBrief, { organizationId: team });
    expect(brief.text).toContain("Old house rule.");
    expect(brief.skills).toEqual([]);

    const number = await owner.as.mutation(api.teamAgent.publish, {
      organizationId: team,
      note: "First go",
    });
    expect(number).toBe(1);
    brief = await member.as.query(api.teamSettings.agentBrief, { organizationId: team });
    expect(brief.text).toContain("Always say which clip is best.");
    expect(brief.text).not.toContain("Old house rule.");
    // Default platforms still come from Setup.
    expect(brief.text).toContain("TikTok");
    expect(brief.skills).toEqual([SKILL]);

    const agent = await member.as.query(api.teamAgent.get, { organizationId: team });
    expect(agent).toMatchObject({ canEdit: false, published: 1, hasDraft: false });
    expect(agent.versions).toEqual([
      expect.objectContaining({ number: 1, note: "First go", byName: "Jordan Owner", skills: 1 }),
    ]);
  });

  test("an earlier version can be put back and published again; history keeps all", async () => {
    const { team, owner } = await setUp();
    const save = (instructions: string) =>
      owner.as.mutation(api.teamAgent.saveDraft, {
        organizationId: team,
        content: { instructions, skills: [] },
      });
    await save("Version one.");
    await owner.as.mutation(api.teamAgent.publish, { organizationId: team });
    await save("Version two.");
    await owner.as.mutation(api.teamAgent.publish, { organizationId: team });

    await owner.as.mutation(api.teamAgent.restore, { organizationId: team, number: 1 });
    let agent = await owner.as.query(api.teamAgent.get, { organizationId: team });
    // Restoring only fills the draft: version 2 is still what the agent uses.
    expect(agent).toMatchObject({ published: 2, hasDraft: true });
    expect(agent.content.instructions).toBe("Version one.");

    await owner.as.mutation(api.teamAgent.publish, { organizationId: team });
    agent = await owner.as.query(api.teamAgent.get, { organizationId: team });
    expect(agent.published).toBe(3);
    expect(agent.versions.map((version) => version.number)).toEqual([3, 2, 1]);
    const one = await owner.as.query(api.teamAgent.version, { organizationId: team, number: 1 });
    expect(one?.content.instructions).toBe("Version one.");
  });

  test("an unchanged draft or no draft is not published, and a draft can be thrown away", async () => {
    const { team, owner } = await setUp();
    await expect(
      owner.as.mutation(api.teamAgent.publish, { organizationId: team }),
    ).rejects.toThrow(/no changes/);
    await owner.as.mutation(api.teamAgent.saveDraft, {
      organizationId: team,
      content: { instructions: "Same.", skills: [] },
    });
    await owner.as.mutation(api.teamAgent.publish, { organizationId: team });
    await owner.as.mutation(api.teamAgent.saveDraft, {
      organizationId: team,
      content: { instructions: "Same. ", skills: [] },
    });
    await expect(
      owner.as.mutation(api.teamAgent.publish, { organizationId: team }),
    ).rejects.toThrow(/same as the published/);
    await owner.as.mutation(api.teamAgent.discardDraft, { organizationId: team });
    const agent = await owner.as.query(api.teamAgent.get, { organizationId: team });
    expect(agent).toMatchObject({ hasDraft: false, published: 1 });
  });

  test("skills are checked before they are kept", async () => {
    const { team, owner } = await setUp();
    const draft = (skills: (typeof SKILL)[]) =>
      owner.as.mutation(api.teamAgent.saveDraft, {
        organizationId: team,
        content: { instructions: "", skills },
      });
    await expect(draft([{ ...SKILL, name: "Thumbnail Ideas" }])).rejects.toThrow(/lowercase/);
    await expect(draft([SKILL, SKILL])).rejects.toThrow(/two skills/);
    await expect(draft([{ ...SKILL, description: " " }])).rejects.toThrow(/when to use/);
  });

  test("members and people off the team cannot change it", async () => {
    const { t, team, member } = await setUp();
    const stranger = await addPerson(t, "Someone Else");
    const content = { instructions: "Mine now.", skills: [] };
    await expect(
      member.as.mutation(api.teamAgent.saveDraft, { organizationId: team, content }),
    ).rejects.toThrow(/owner or admin/);
    await expect(
      member.as.mutation(api.teamAgent.publish, { organizationId: team }),
    ).rejects.toThrow(/owner or admin/);
    await expect(
      member.as.mutation(api.teamAgent.restore, { organizationId: team, number: 1 }),
    ).rejects.toThrow(/owner or admin/);
    await expect(stranger.as.query(api.teamAgent.get, { organizationId: team })).rejects.toThrow(
      /not on this team/,
    );
  });
});
