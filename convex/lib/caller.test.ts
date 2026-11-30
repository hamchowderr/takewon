import { describe, expect, test } from "vitest";
import { components } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";
import { getCaller } from "./caller";

describe("getCaller", () => {
  test("returns the signed-in person", async () => {
    const t = backend();
    const team = await addTeam(t, "North");
    const person = await addPerson(t, "Ada", [team], "owner");
    const caller = await person.as.run((ctx) => getCaller(ctx));
    expect(caller?._id).toBe(person.id);
  });

  test("returns nothing when nobody is signed in", async () => {
    const t = backend();
    expect(await t.run(async (ctx) => (await getCaller(ctx)) ?? null)).toBeNull();
  });

  test("returns nothing once the session has expired", async () => {
    const t = backend();
    const team = await addTeam(t, "North");
    const person = await addPerson(t, "Ada", [team], "owner");
    await t.run(async (ctx) => {
      await ctx.runMutation(components.betterAuth.adapter.updateMany, {
        input: {
          model: "session",
          where: [{ field: "userId", value: person.id }],
          update: { expiresAt: Date.now() - 1000 },
        },
        paginationOpts: { numItems: 10, cursor: null },
      });
    });
    expect(await person.as.run(async (ctx) => (await getCaller(ctx)) ?? null)).toBeNull();
  });

  test("returns nothing when the session belongs to someone else", async () => {
    const t = backend();
    const team = await addTeam(t, "North");
    const ada = await addPerson(t, "Ada", [team], "owner");
    const bob = await addPerson(t, "Bob", [team], "member");
    const sessionId = await t.run(async (ctx) => {
      const session = await ctx.runQuery(components.betterAuth.adapter.findOne, {
        model: "session",
        where: [{ field: "userId", value: bob.id }],
      });
      return (session as { _id: string })._id;
    });
    const mixed = t.withIdentity({ subject: ada.id, sessionId });
    expect(await mixed.run(async (ctx) => (await getCaller(ctx)) ?? null)).toBeNull();
  });
});
