import { expect, test } from "vitest";
import { internal } from "../_generated/api";
import { titleCaseName } from "./starterNames";
import { addPerson, addTeam, backend } from "../test.setup";

// Ready-made automations are named in Title Case. Ones made before that keep their old
// sentence-case name until this renames them; a name someone chose is left alone.

test("an old ready-made name becomes Title Case, and other names stay", () => {
  expect(titleCaseName("Clips for social")).toBe("Clips For Social");
  expect(titleCaseName("Every shape from one upload")).toBe("Every Shape From One Upload");
  expect(titleCaseName("Clips For Social")).toBeNull();
  expect(titleCaseName("Weekly clips for Sam")).toBeNull();
});

test("renames every team's automations still called by an old ready-made name", async () => {
  const t = backend();
  const team = await addTeam(t, "Kim Talks");
  const rae = await addPerson(t, "Rae Kim", [team]);
  const ids = await t.run(async (ctx) => {
    const add = (name: string) =>
      ctx.db.insert("automations", {
        organizationId: team,
        name,
        enabled: false,
        trigger: { kind: "manual" },
        nodes: [],
        edges: [],
        hookToken: `token-${name}`,
        nextRunAt: null,
        createdBy: rae.id,
        updatedAt: 0,
      });
    return [await add("Clips for social"), await add("Music release pack"), await add("Mine")];
  });
  await t.mutation(internal.automations.starterNames.titleCase, {});
  await t.finishAllScheduledFunctions(() => {});
  const names = await t.run(async (ctx) =>
    Promise.all(ids.map(async (id) => (await ctx.db.get(id))?.name)),
  );
  expect(names).toEqual(["Clips For Social", "Music Release Pack", "Mine"]);
});
