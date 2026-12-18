import { describe, expect, test } from "vitest";
import { api } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";

// The Agent page's Tools tab: each tool is set to allow, ask or off per team, owners and
// admins change it, and the agent server gets every tool's setting with the team's brief.

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Example Studio");
  const owner = await addPerson(t, "Jordan Owner", [team], "owner");
  const member = await addPerson(t, "Maya Member", [team], "member");
  return { t, team, owner, member };
}

describe("agent tool settings", () => {
  test("a team starts with the usual settings, in the page and in the brief", async () => {
    const { team, member } = await setUp();
    const tools = await member.as.query(api.agent.agentTools.get, { organizationId: team });
    expect(tools.canEdit).toBe(false);
    expect(tools.settings).toMatchObject({ build: "ask", search: "allow", switch: "ask" });
    const brief = await member.as.query(api.team.teamSettings.agentBrief, { organizationId: team });
    expect(brief.tools).toEqual(tools.settings);
  });

  test("an owner's change reaches the brief and Try It at once, without publishing", async () => {
    const { team, owner, member } = await setUp();
    await owner.as.mutation(api.agent.agentTools.set, {
      organizationId: team,
      tool: "browser",
      setting: "off",
    });
    await owner.as.mutation(api.agent.agentTools.set, {
      organizationId: team,
      tool: "build",
      setting: "allow",
    });
    const brief = await member.as.query(api.team.teamSettings.agentBrief, { organizationId: team });
    expect(brief.tools).toMatchObject({ browser: "off", build: "allow" });
    const tried = await member.as.query(api.agent.teamAgent.tryBrief, {
      organizationId: team,
      version: "draft",
    });
    expect(tried.tools).toMatchObject({ browser: "off", build: "allow" });
    // The instructions and skills are untouched: nothing became a draft.
    const agent = await owner.as.query(api.agent.teamAgent.get, { organizationId: team });
    expect(agent.hasDraft).toBe(false);
  });

  test("members cannot change settings", async () => {
    const { team, member } = await setUp();
    await expect(
      member.as.mutation(api.agent.agentTools.set, {
        organizationId: team,
        tool: "build",
        setting: "off",
      }),
    ).rejects.toThrow();
  });

  test("a tool that always asks cannot be set to allow, and unknown tools are refused", async () => {
    const { team, owner } = await setUp();
    await expect(
      owner.as.mutation(api.agent.agentTools.set, {
        organizationId: team,
        tool: "switch",
        setting: "allow",
      }),
    ).rejects.toThrow(/not a setting/);
    await expect(
      owner.as.mutation(api.agent.agentTools.set, {
        organizationId: team,
        tool: "read",
        setting: "off",
      }),
    ).rejects.toThrow(/no agent tool/);
    await expect(
      owner.as.mutation(api.agent.agentTools.set, {
        organizationId: team,
        tool: "nope",
        setting: "ask",
      }),
    ).rejects.toThrow(/no agent tool/);
  });
});
