import { describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { encryptSecret } from "../lib/crypto";
import { linkedAccounts } from "../lib/linkAccount.testkit";
import {
  connectionOf,
  expireGoogle,
  JORDAN,
  meetingEnded,
  refreshes,
  setUp,
} from "./googleMeet.testkit";

// Google Meet and Google Drive connected before sign-ins moved to Better Auth: each row
// kept its own encrypted tokens. team/accountMoves.ts moves them onto the member's one
// linked Google account, so nobody connects again.

type SetUp = Awaited<ReturnType<typeof setUp>>;

async function oldTokens() {
  return {
    accessTokenCipher: await encryptSecret("access-old"),
    refreshTokenCipher: await encryptSecret("refresh-1"),
    expiresAt: Date.now() + 60 * 60_000,
  };
}

async function oldMeet(setup: SetUp, userId = setup.owner.id) {
  const tokens = await oldTokens();
  return await setup.t.run((ctx) =>
    ctx.db.insert("googleMeetConnections", {
      organizationId: setup.team,
      userId,
      googleUserId: JORDAN.sub,
      googleEmail: JORDAN.email,
      googleName: JORDAN.name,
      ...tokens,
      connectedAt: Date.now() - 86_400_000,
      autoImport: true,
      watchFrom: Date.now() - 86_400_000,
    }),
  );
}

async function oldDrive(setup: SetUp) {
  const tokens = await oldTokens();
  return await setup.t.run((ctx) =>
    ctx.db.insert("googleDriveConnections", {
      organizationId: setup.team,
      userId: setup.owner.id,
      googleUserId: JORDAN.sub,
      googleEmail: JORDAN.email,
      googleName: JORDAN.name,
      ...tokens,
      connectedAt: Date.now() - 86_400_000,
      autoImport: true,
    }),
  );
}

const check = (setup: SetUp, connectionId: Id<"googleMeetConnections">) =>
  setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId });

describe("moving Google sign-ins to Better Auth", () => {
  test("old Meet and Drive rows share one linked account and keep working with no reconnect", async () => {
    const setup = await setUp();
    const meetId = await oldMeet(setup);
    const driveId = await oldDrive(setup);
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({
      googleMeet: 1,
      googleDrive: 1,
    });

    const meet = await setup.t.run((ctx) => ctx.db.get(meetId));
    const drive = await setup.t.run((ctx) => ctx.db.get(driveId));
    const linked = await linkedAccounts(setup.t, "google-workspace");
    expect(linked).toHaveLength(1);
    expect(linked[0]).toMatchObject({ userId: setup.owner.id, accountId: JORDAN.sub });
    expect(linked[0].accessToken).not.toContain("access-old");
    expect(linked[0].scope).toContain("drive.meet.readonly");
    for (const row of [meet, drive]) {
      expect(row?.authAccountId).toBe(linked[0]._id);
      expect(row?.accessTokenCipher).toBeUndefined();
      expect(row?.refreshTokenCipher).toBeUndefined();
      expect(row?.expiresAt).toBeUndefined();
    }
    const shown = await setup.owner.as.query(api.integrations.googleDrive.forTeam, {
      organizationId: setup.team,
    });
    expect(shown?.me).toMatchObject({ signInLost: false, autoImport: true });

    // The kept access token works as it is.
    meetingEnded();
    expect(await check(setup, meetId)).toBe(1);
    expect(refreshes).toBe(0);

    // Once it runs out, the moved refresh token renews it.
    await expireGoogle(setup, Date.now() - 1000);
    meetingEnded({ id: "conf-2", file: "file-2" });
    await check(setup, meetId);
    expect(refreshes).toBe(1);
    expect((await connectionOf(setup)).signInLostAt).toBeUndefined();
  });

  test("running it again moves nothing more", async () => {
    const setup = await setUp();
    await oldMeet(setup);
    await setup.t.action(internal.team.accountMoves.run, {});
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({
      googleMeet: 0,
      googleDrive: 0,
    });
    expect(await linkedAccounts(setup.t, "google-workspace")).toHaveLength(1);
  });

  test("a Google account already linked to someone else asks to be connected again", async () => {
    const setup = await setUp();
    await oldMeet(setup, setup.member.id);
    await setup.t.action(internal.team.accountMoves.run, {});
    const ownerRow = await oldMeet(setup);
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({
      googleMeet: 0,
    });
    const row = await setup.t.run((ctx) => ctx.db.get(ownerRow));
    expect(row?.signInLostAt).toBeTypeOf("number");
    expect(row?.authAccountId).toBeUndefined();
  });

  test("the newest sign-in's tokens are kept when an older row moves after it", async () => {
    const setup = await setUp();
    const DAY = 86_400_000;
    // Meet was connected yesterday; Drive two days ago with a refresh token Google has
    // since replaced. Drive moves after Meet and must not put its old token back.
    const meetId = await setup.t.run(async (ctx) =>
      ctx.db.insert("googleMeetConnections", {
        organizationId: setup.team,
        userId: setup.owner.id,
        googleUserId: JORDAN.sub,
        googleEmail: JORDAN.email,
        googleName: JORDAN.name,
        accessTokenCipher: await encryptSecret("access-new"),
        refreshTokenCipher: await encryptSecret("refresh-1"),
        expiresAt: Date.now() + 60 * 60_000,
        connectedAt: Date.now() - DAY,
        autoImport: true,
        watchFrom: Date.now() - DAY,
      }),
    );
    await setup.t.run(async (ctx) =>
      ctx.db.insert("googleDriveConnections", {
        organizationId: setup.team,
        userId: setup.owner.id,
        googleUserId: JORDAN.sub,
        googleEmail: JORDAN.email,
        googleName: JORDAN.name,
        accessTokenCipher: await encryptSecret("access-old"),
        refreshTokenCipher: await encryptSecret("refresh-replaced"),
        expiresAt: Date.now() + 60 * 60_000,
        connectedAt: Date.now() - 2 * DAY,
        autoImport: true,
      }),
    );
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({
      googleMeet: 1,
      googleDrive: 1,
      failed: 0,
    });
    await expireGoogle(setup, Date.now() - 1000);
    meetingEnded();
    await check(setup, meetId);
    expect(refreshes).toBe(1);
    expect((await connectionOf(setup)).signInLostAt).toBeUndefined();
  });
});
