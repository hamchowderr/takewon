import { afterEach, describe, expect, test } from "vitest";
import { api, components } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";

type Backend = ReturnType<typeof backend>;

afterEach(() => {
  delete process.env.REQUIRE_EMAIL_VERIFICATION;
});

/** An invitation as Better Auth stores it. */
async function invite(t: Backend, organizationId: string, email: string, extra = {}) {
  const now = Date.now();
  await t.run((ctx) =>
    ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: "invitation",
        data: {
          organizationId,
          email,
          role: "member",
          status: "pending",
          expiresAt: now + 86_400_000,
          createdAt: now,
          inviterId: "someone",
          ...extra,
        },
      } as never,
    }),
  );
}

async function verify(t: Backend, userId: string, emailVerified: boolean) {
  await t.run((ctx) =>
    ctx.runMutation(components.betterAuth.adapter.updateOne, {
      input: { model: "user", where: [{ field: "_id", value: userId }], update: { emailVerified } },
    } as never),
  );
}

describe("teams waiting for someone who signed up without the invitation's link", () => {
  test("lists the open invitations to their address, with each team's name", async () => {
    const t = backend();
    const salt = await addTeam(t, "Salt House");
    const north = await addTeam(t, "Northside Edit Co");
    const theo = await addPerson(t, "Theo Grant");
    await invite(t, salt, "theo.grant@example.test");
    await invite(t, north, "theo.grant@example.test", { role: "admin" });
    // Not theirs, accepted already, or out of date.
    await invite(t, north, "someone.else@example.test");
    await invite(t, salt, "theo.grant@example.test", { status: "accepted" });
    await invite(t, salt, "theo.grant@example.test", { expiresAt: Date.now() - 1 });

    const waiting = await theo.as.query(api.paid.invitations.waitingForMe, {});
    expect(waiting.map(({ organizationName, role }) => ({ organizationName, role }))).toEqual(
      expect.arrayContaining([
        { organizationName: "Salt House", role: "member" },
        { organizationName: "Northside Edit Co", role: "admin" },
      ]),
    );
    expect(waiting).toHaveLength(2);
    expect(waiting.find((each) => each.organizationName === "Salt House")?.organizationId).toBe(
      salt,
    );
  });

  test("where this copy checks email addresses, nothing until theirs is checked", async () => {
    process.env.REQUIRE_EMAIL_VERIFICATION = "true";
    const t = backend();
    const salt = await addTeam(t, "Salt House");
    const theo = await addPerson(t, "Theo Grant");
    await invite(t, salt, "theo.grant@example.test");
    await verify(t, theo.id, false);
    expect(await theo.as.query(api.paid.invitations.waitingForMe, {})).toEqual([]);
    await verify(t, theo.id, true);
    expect(await theo.as.query(api.paid.invitations.waitingForMe, {})).toHaveLength(1);
  });

  test("nobody signed in sees nothing", async () => {
    const t = backend();
    await invite(t, await addTeam(t, "Salt House"), "theo.grant@example.test");
    expect(await t.query(api.paid.invitations.waitingForMe, {})).toEqual([]);
  });
});
