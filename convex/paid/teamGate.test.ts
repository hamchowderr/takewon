import { afterEach, describe, expect, test } from "vitest";
import { createAuthOptions } from "../auth";
import { addPerson, addTeam, backend } from "../test.setup";

afterEach(() => {
  delete process.env.TAKEWON_EDITION;
});

type OrgOptions = {
  membershipLimit: () => Promise<number>;
  organizationLimit: (user: { id: string }) => Promise<boolean>;
  organizationHooks: { beforeCreateInvitation: () => Promise<void> };
};

/** The organization plugin's options, as Better Auth builds them for a call. */
function organizationOptions(ctx: unknown): OrgOptions {
  const options = createAuthOptions(ctx as never) as unknown as {
    plugins: { id: string; options: OrgOptions }[];
  };
  return options.plugins.find((plugin) => plugin.id === "organization")!.options;
}

describe("team limits by edition", () => {
  test("on the hosted edition, teams have no limits", async () => {
    process.env.TAKEWON_EDITION = "hosted";
    const t = backend();
    const maya = await addPerson(t, "Maya Ortiz", [await addTeam(t, "Salt House")]);
    await t.run(async (ctx) => {
      const org = organizationOptions(ctx);
      expect(await org.membershipLimit()).toBe(100);
      expect(await org.organizationLimit({ id: maya.id })).toBe(false);
      await expect(org.organizationHooks.beforeCreateInvitation()).resolves.toBeUndefined();
    });
  });

  test("a self-hosted copy without a key is Community: one person per team, one team each, and no invitations", async () => {
    const t = backend();
    const maya = await addPerson(t, "Maya Ortiz", [await addTeam(t, "Salt House")]);
    const ana = await addPerson(t, "Ana Lima");
    await t.run(async (ctx) => {
      const org = organizationOptions(ctx);
      expect(await org.membershipLimit()).toBe(1);
      // A second team is refused with the feature's name, not Better Auth's own words.
      await expect(org.organizationLimit({ id: maya.id })).rejects.toThrow(
        /More Than One Team needs a takewon licence key/,
      );
      expect(await org.organizationLimit({ id: ana.id })).toBe(false);
      await expect(org.organizationHooks.beforeCreateInvitation()).rejects.toThrow(
        /Team Members and Sharing needs a takewon licence key/,
      );
    });
  });
});
