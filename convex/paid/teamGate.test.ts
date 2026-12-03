import { afterEach, describe, expect, test } from "vitest";
import { createAuthOptions } from "../auth";

afterEach(() => {
  delete process.env.LICENSE_GATES;
});

type OrgPlugin = {
  id: string;
  options: {
    membershipLimit?: number;
    organizationLimit?: number;
    organizationHooks: { beforeCreateInvitation: () => Promise<void> };
  };
};

function organizationOptions() {
  const options = createAuthOptions({} as never) as { plugins: OrgPlugin[] };
  return options.plugins.find((plugin) => plugin.id === "organization")!.options;
}

describe("team limits by edition", () => {
  test("until gates are on, teams work as they do today", async () => {
    const org = organizationOptions();
    expect(org.membershipLimit).toBe(100);
    expect(org.organizationLimit).toBeUndefined();
    await expect(org.organizationHooks.beforeCreateInvitation()).resolves.toBeUndefined();
  });

  test("with gates on, Community has one person per team, one team each, and no invitations", async () => {
    process.env.LICENSE_GATES = "on";
    const org = organizationOptions();
    expect(org.membershipLimit).toBe(1);
    expect(org.organizationLimit).toBe(1);
    await expect(org.organizationHooks.beforeCreateInvitation()).rejects.toThrow(
      /Team Members And Sharing needs a takewon licence key/,
    );
  });
});
