import { describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api";
import { encryptSecret } from "../lib/crypto";
import { expireLinked, linkedAccounts } from "../lib/linkAccount.testkit";
import { ZOOM, ZOOM_ACCOUNT } from "../lib/linkProviders/shared";
import { ACCOUNT_SECRET, JORDAN, refreshes, setUp, tradedWith } from "./zoom.testkit";

// Zoom connected before sign-ins moved to Better Auth: each row kept its own encrypted
// tokens. team/accountMoves.ts moves them onto the member's linked Zoom account, one per
// Zoom app, so nobody connects again.

type SetUp = Awaited<ReturnType<typeof setUp>>;

async function oldZoom(setup: SetUp, { wholeAccount = false, userId = setup.owner.id } = {}) {
  const tokens = {
    accessTokenCipher: await encryptSecret("access-old"),
    refreshTokenCipher: await encryptSecret("refresh-1"),
    expiresAt: Date.now() + 60 * 60_000,
  };
  return await setup.t.run((ctx) =>
    ctx.db.insert("zoomConnections", {
      organizationId: setup.team,
      userId,
      zoomUserId: JORDAN.id,
      zoomAccountId: JORDAN.account_id,
      zoomEmail: JORDAN.email,
      zoomName: JORDAN.display_name,
      ...tokens,
      connectedAt: Date.now() - 86_400_000,
      autoImport: true,
      ...(wholeAccount ? { wholeAccount: true } : {}),
    }),
  );
}

function withAccountApp() {
  process.env.ZOOM_ACCOUNT_CLIENT_ID = "zoom-account-client-id";
  process.env.ZOOM_ACCOUNT_CLIENT_SECRET = "zoom-account-client-secret";
  process.env.ZOOM_ACCOUNT_WEBHOOK_SECRET = ACCOUNT_SECRET;
}

describe("moving Zoom sign-ins to Better Auth", () => {
  test("a member's own Zoom and a whole account move to the two apps' providers", async () => {
    withAccountApp();
    const setup = await setUp();
    const mineId = await oldZoom(setup);
    const wholeId = await oldZoom(setup, { wholeAccount: true });
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({ zoom: 2 });

    const [person] = await linkedAccounts(setup.t, ZOOM);
    const [account] = await linkedAccounts(setup.t, ZOOM_ACCOUNT);
    expect(person).toMatchObject({ userId: setup.owner.id, accountId: JORDAN.id });
    expect(account).toMatchObject({ userId: setup.owner.id, accountId: JORDAN.id });
    expect(person.accessToken).not.toContain("access-old");
    const mine = await setup.t.run((ctx) => ctx.db.get(mineId));
    const whole = await setup.t.run((ctx) => ctx.db.get(wholeId));
    expect(mine?.authAccountId).toBe(person._id);
    expect(whole?.authAccountId).toBe(account._id);
    for (const row of [mine, whole]) {
      expect(row?.accessTokenCipher).toBeUndefined();
      expect(row?.refreshTokenCipher).toBeUndefined();
      expect(row?.expiresAt).toBeUndefined();
    }

    // Once the sign-in runs out, the moved refresh token renews it with that app's keys.
    await expireLinked(setup.t, ZOOM_ACCOUNT);
    await setup.owner.as.action(api.integrations.zoom.pastRecordings, {
      organizationId: setup.team,
    });
    expect(refreshes).toBe(1);
    expect(tradedWith["refresh-1"]).toBe("account");
  });

  test("running it again moves nothing more", async () => {
    const setup = await setUp();
    await oldZoom(setup);
    await setup.t.action(internal.team.accountMoves.run, {});
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({ zoom: 0 });
    expect(await linkedAccounts(setup.t, ZOOM)).toHaveLength(1);
  });

  test("a Zoom user already linked to someone else stays put and is asked to connect again", async () => {
    const setup = await setUp();
    await oldZoom(setup, { userId: setup.member.id });
    await setup.t.action(internal.team.accountMoves.run, {});
    const ownerRow = await oldZoom(setup);
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({ zoom: 0 });
    const row = await setup.t.run((ctx) => ctx.db.get(ownerRow));
    expect(row?.authAccountId).toBeUndefined();
    await expect(
      setup.owner.as.action(api.integrations.zoom.pastRecordings, { organizationId: setup.team }),
    ).rejects.toThrow(/connect Zoom again/);
  });
});
