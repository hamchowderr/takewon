import { describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api";
import { encryptSecret } from "../lib/crypto";
import { linkedAccounts } from "../lib/linkAccount.testkit";
import {
  expireMicrosoft,
  JORDAN,
  recording,
  refreshes,
  setFiles,
  setUp,
  uploads,
} from "./microsoft.testkit";

// Microsoft 365 and OneDrive connected before sign-ins moved to Better Auth: each row kept
// its own encrypted tokens. team/accountMoves.ts moves them onto the member's one linked
// Microsoft account, so nobody connects again.

type SetUp = Awaited<ReturnType<typeof setUp>>;

async function oldTokens() {
  return {
    accessTokenCipher: await encryptSecret("access-old"),
    refreshTokenCipher: await encryptSecret("refresh-1"),
    expiresAt: Date.now() + 60 * 60_000,
  };
}

async function oldMicrosoft(setup: SetUp, userId = setup.owner.id) {
  const tokens = await oldTokens();
  return await setup.t.run((ctx) =>
    ctx.db.insert("microsoftConnections", {
      organizationId: setup.team,
      userId,
      msUserId: JORDAN.id,
      msEmail: JORDAN.mail!,
      msName: JORDAN.displayName,
      ...tokens,
      connectedAt: Date.now() - 86_400_000,
      autoImport: true,
      recordingsFolderId: "folder-rec",
      sharedGranted: true,
    }),
  );
}

async function oldOneDrive(setup: SetUp) {
  const tokens = await oldTokens();
  return await setup.t.run((ctx) =>
    ctx.db.insert("oneDriveConnections", {
      organizationId: setup.team,
      userId: setup.owner.id,
      msUserId: JORDAN.id,
      email: JORDAN.mail!,
      name: JORDAN.displayName,
      ...tokens,
      connectedAt: Date.now() - 86_400_000,
      autoImport: true,
    }),
  );
}

describe("moving Microsoft sign-ins to Better Auth", () => {
  test("old Microsoft 365 and OneDrive rows share one linked account and keep working", async () => {
    const setup = await setUp();
    const recordingsId = await oldMicrosoft(setup);
    const driveId = await oldOneDrive(setup);
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({
      microsoft: 1,
      oneDrive: 1,
    });

    const linked = await linkedAccounts(setup.t, "microsoft");
    expect(linked).toHaveLength(1);
    expect(linked[0]).toMatchObject({ userId: setup.owner.id, accountId: JORDAN.id });
    expect(linked[0].accessToken).not.toContain("access-old");
    // The scopes each row was granted, shared files included.
    for (const scope of ["Files.Read", "Files.Read.All", "Files.ReadWrite", "offline_access"]) {
      expect(linked[0].scope?.split(",")).toContain(scope);
    }
    for (const row of [
      await setup.t.run((ctx) => ctx.db.get(recordingsId)),
      await setup.t.run((ctx) => ctx.db.get(driveId)),
    ]) {
      expect(row?.authAccountId).toBe(linked[0]._id);
      expect(row?.accessTokenCipher).toBeUndefined();
      expect(row?.refreshTokenCipher).toBeUndefined();
      expect(row?.expiresAt).toBeUndefined();
    }
    const shown = await setup.owner.as.query(api.integrations.oneDrive.forTeam, {
      organizationId: setup.team,
    });
    expect(shown?.me).toMatchObject({ needsReconnect: false, autoImport: true });

    // The kept access token works as it is.
    setFiles([recording()]);
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: recordingsId });
    expect(await uploads(setup.t)).toHaveLength(1);
    expect(refreshes).toBe(0);

    // Once it runs out, the moved refresh token renews it.
    await expireMicrosoft(setup, Date.now() - 1000);
    setFiles([recording(), recording("item-2", "Retro-20261118_180000-Meeting Recording.mp4")]);
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: recordingsId });
    expect(refreshes).toBe(1);
    expect(await uploads(setup.t)).toHaveLength(2);
  });

  test("running it again moves nothing more", async () => {
    const setup = await setUp();
    await oldMicrosoft(setup);
    await setup.t.action(internal.team.accountMoves.run, {});
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({
      microsoft: 0,
      oneDrive: 0,
    });
    expect(await linkedAccounts(setup.t, "microsoft")).toHaveLength(1);
  });

  test("a Microsoft account already linked to someone else asks to be connected again", async () => {
    const setup = await setUp();
    await oldMicrosoft(setup, setup.member.id);
    await setup.t.action(internal.team.accountMoves.run, {});
    const ownerRow = await oldMicrosoft(setup);
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({
      microsoft: 0,
    });
    const row = await setup.t.run((ctx) => ctx.db.get(ownerRow));
    expect(row?.needsReconnect).toBe(true);
    expect(row?.authAccountId).toBeUndefined();
  });
});
