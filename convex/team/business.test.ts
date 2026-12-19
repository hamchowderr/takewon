import { describe, expect, test } from "vitest";
import { api } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Maya Ortiz", [team], "owner");
  const member = await addPerson(t, "Sam Lee", [team]);
  const stranger = await addPerson(t, "Ana Cruz");
  return { t, team, owner, member, stranger };
}

describe("what a team says about its business", () => {
  test("starts unanswered; owners and admins may answer", async () => {
    const { team, owner, member } = await setUp();
    expect(await owner.as.query(api.team.business.get, { organizationId: team })).toEqual({
      answered: false,
      canEdit: true,
    });
    expect(await member.as.query(api.team.business.get, { organizationId: team })).toMatchObject({
      canEdit: false,
    });
  });

  test("is saved tidied, read back by the whole team, and replaced as a whole", async () => {
    const { team, owner, member } = await setUp();
    await owner.as.mutation(api.team.business.save, {
      organizationId: team,
      about: "  Maya, a podcast host.  ",
      audience: "Founders",
      promise: "",
    });
    expect(await member.as.query(api.team.business.get, { organizationId: team })).toEqual({
      about: "Maya, a podcast host.",
      audience: "Founders",
      answered: true,
      canEdit: false,
    });
    await owner.as.mutation(api.team.business.save, { organizationId: team, about: "Maya." });
    expect(await owner.as.query(api.team.business.get, { organizationId: team })).toEqual({
      about: "Maya.",
      answered: true,
      canEdit: true,
    });
  });

  test("only owners and admins of the team change it", async () => {
    const { team, member, stranger } = await setUp();
    await expect(
      member.as.mutation(api.team.business.save, { organizationId: team, about: "x" }),
    ).rejects.toThrow();
    await expect(
      stranger.as.mutation(api.team.business.save, { organizationId: team, about: "x" }),
    ).rejects.toThrow();
  });

  test("hands the first link to the agent as the team's site, once", async () => {
    const { t, team, owner } = await setUp();
    const scheduled = async () =>
      (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter((each) =>
        each.name.includes("agentSites"),
      );
    await owner.as.mutation(api.team.business.save, {
      organizationId: team,
      links: "Shop: www.salt.example and https://youtube.com/@salt",
    });
    const kept = await scheduled();
    expect(kept).toHaveLength(1);
    expect(kept[0]!.args[0]).toMatchObject({
      organizationId: team,
      url: "https://www.salt.example/",
      share: true,
    });
    // Saving again with the same first link does not send it again.
    await owner.as.mutation(api.team.business.save, {
      organizationId: team,
      about: "Salt House",
      links: "www.salt.example",
    });
    expect(await scheduled()).toHaveLength(1);
  });

  test("reaches the agent's brief", async () => {
    const { team, owner, member } = await setUp();
    await owner.as.mutation(api.team.business.save, {
      organizationId: team,
      about: "Maya, a podcast host.",
      promise: "Honest interviews.",
    });
    const brief = await member.as.query(api.team.teamSettings.agentBrief, { organizationId: team });
    expect(brief.text).toContain("Who they are and what they offer: Maya, a podcast host.");
    expect(brief.text).toContain("What they promise and what makes them different");
  });
});
