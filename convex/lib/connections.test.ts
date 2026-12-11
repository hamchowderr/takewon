import { describe, expect, test } from "vitest";
import { addPerson, addTeam, backend } from "../test.setup";
import {
  beginLink,
  importShown,
  latestOnTeam,
  myConnection,
  othersOnTeam,
  refuseAccount,
  requireConnection,
  sendShown,
  spendLinkStart,
  takeLinkStart,
  teamConnections,
  unlinkMember,
} from "./connections";

// What the integrations a member connects from Settings share: starting a sign-in, using
// it up, and how teammates and files are listed.

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Studio");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const member = await addPerson(t, "Sam Park", [team]);
  return { t, team, owner, member };
}

describe("starting a sign-in", () => {
  test("a member gets a nonce that is used once; a stranger or an unset service is refused", async () => {
    const { t, team, owner } = await setUp();
    const stranger = await addPerson(t, "Ana Ruiz");
    const ready = { name: "Dropbox", ready: true };

    await expect(
      stranger.as.run((ctx) => beginLink(ctx, "dropboxLinkStarts", team, ready)),
    ).rejects.toThrow();
    await expect(
      owner.as.run((ctx) =>
        beginLink(ctx, "dropboxLinkStarts", team, { name: "Dropbox", ready: false }),
      ),
    ).rejects.toThrow("Dropbox is not set up on this dashboard yet.");

    const nonce = await owner.as.run((ctx) => beginLink(ctx, "dropboxLinkStarts", team, ready));
    expect(nonce).toMatch(/^[0-9a-f]+$/);
    expect(await t.run((ctx) => takeLinkStart(ctx, "oneDriveLinkStarts", nonce))).toBeNull();
    expect(await t.run((ctx) => takeLinkStart(ctx, "dropboxLinkStarts", nonce))).toEqual({
      organizationId: team,
      userId: owner.id,
    });
    expect(await t.run((ctx) => takeLinkStart(ctx, "dropboxLinkStarts", nonce))).toBeNull();
  });

  test("a sign-in started over 15 minutes ago is not finished, and is cleared", async () => {
    const { t, team, owner } = await setUp();
    await t.run((ctx) =>
      ctx.db.insert("googleMeetLinkStarts", {
        nonce: "old",
        organizationId: team,
        userId: owner.id,
        createdAt: Date.now() - 16 * 60 * 1000,
      }),
    );
    expect(await t.run((ctx) => takeLinkStart(ctx, "googleMeetLinkStarts", "old"))).toBeNull();
    expect(await t.run((ctx) => ctx.db.query("googleMeetLinkStarts").collect())).toEqual([]);
  });
});

describe("a sign-in started for something", () => {
  test("comes back whole, so the caller knows what it was for", async () => {
    const { t, team, owner } = await setUp();
    await t.run((ctx) =>
      ctx.db.insert("teamsLinkStarts", {
        nonce: "n1",
        organizationId: team,
        userId: owner.id,
        kind: "organization",
        createdAt: Date.now(),
      }),
    );
    const row = await t.run((ctx) => spendLinkStart(ctx, "teamsLinkStarts", "n1"));
    expect(row).toMatchObject({ organizationId: team, userId: owner.id, kind: "organization" });
    expect(await t.run((ctx) => spendLinkStart(ctx, "teamsLinkStarts", "n1"))).toBeNull();
  });
});

describe("unlinking a chat account", () => {
  test("forgets only the caller's own link", async () => {
    const { t, team, owner, member } = await setUp();
    for (const [userId, chatId] of [
      [owner.id, "c-1"],
      [member.id, "c-2"],
    ]) {
      await t.run((ctx) =>
        ctx.db.insert("telegramPeople", {
          organizationId: team,
          userId,
          telegramUserId: chatId,
          chatId,
          telegramName: "Someone",
          linkedAt: 0,
        }),
      );
    }
    await member.as.run((ctx) => unlinkMember(ctx, "telegramPeople", team));
    const left = await t.run((ctx) => ctx.db.query("telegramPeople").collect());
    expect(left.map((one) => one.userId)).toEqual([owner.id]);
  });
});

describe("listing what the team connected", () => {
  test("teammates show with their own name, never the viewer", async () => {
    const { t, owner, member } = await setUp();
    const connections = [
      { userId: owner.id, name: "Jordan's Dropbox" },
      { userId: member.id, name: "Sam's Dropbox" },
    ];
    const others = await t.run((ctx) =>
      othersOnTeam(ctx, connections, owner.id, (one) => ({ name: one.name })),
    );
    expect(others).toEqual([{ name: "Sam's Dropbox", memberName: "Sam Park" }]);
  });

  test("files in and out keep only what Settings shows", () => {
    const shown = importShown({
      _id: "i1",
      organizationId: "team",
      fileId: "id:1",
      contentHash: "h",
      name: "talk.mp4",
      path: "/talk.mp4",
      status: "failed",
      error: "Too big",
    } as never);
    expect(shown).toEqual({
      _id: "i1",
      name: "talk.mp4",
      path: "/talk.mp4",
      status: "failed",
      error: "Too big",
    });
    expect(
      sendShown({
        _id: "s1",
        name: "clip.mp4",
        automationName: "Clips",
        folder: "/Out",
        size: 10,
        offset: 4,
        status: "sending",
      } as never),
    ).toEqual({
      _id: "s1",
      name: "clip.mp4",
      automationName: "Clips",
      folder: "/Out",
      size: 10,
      offset: 4,
      status: "sending",
      error: null,
    });
  });
});

describe("the caller's own connection", () => {
  test("found by member on the team; refused with what to connect when there is none", async () => {
    const { t, team, owner, member } = await setUp();
    const id = await t.run((ctx) =>
      ctx.db.insert("oneDriveConnections", {
        organizationId: team,
        userId: owner.id,
        msUserId: "ms-1",
        email: "jordan@studio.test",
        name: "Jordan Lee",
        accessTokenCipher: "x",
        refreshTokenCipher: "x",
        expiresAt: 0,
        connectedAt: 0,
        autoImport: true,
      }),
    );
    const mine = await owner.as.run((ctx) => requireConnection(ctx, "oneDriveConnections", team));
    expect(mine._id).toBe(id);
    expect(await member.as.run((ctx) => myConnection(ctx, "oneDriveConnections", team))).toBeNull();
    await expect(
      member.as.run((ctx) => requireConnection(ctx, "oneDriveConnections", team)),
    ).rejects.toThrow("Connect your OneDrive first.");
    await expect(
      member.as.run((ctx) => requireConnection(ctx, "microsoftConnections", team)),
    ).rejects.toThrow("Connect your Microsoft account first.");
  });
});

describe("saving an account that just signed in", () => {
  test("refused when the member left, or the account is held elsewhere", async () => {
    const { t, team, owner, member } = await setUp();
    const otherTeam = await addTeam(t, "Elsewhere");
    const args = { organizationId: team, userId: owner.id };
    expect(await t.run((ctx) => refuseAccount(ctx, args, []))).toBeNull();
    expect(await t.run((ctx) => refuseAccount(ctx, args, [args]))).toBeNull();
    expect(
      await t.run((ctx) =>
        refuseAccount(ctx, args, [{ organizationId: otherTeam, userId: owner.id }]),
      ),
    ).toBe("taken");
    expect(
      await t.run((ctx) => refuseAccount(ctx, args, [{ organizationId: team, userId: member.id }])),
    ).toBe("taken_here");
    expect(
      await t.run((ctx) => refuseAccount(ctx, { organizationId: otherTeam, userId: owner.id }, [])),
    ).toBe("not_member");
  });
});

describe("what a Settings card starts from", () => {
  test("the viewer's own connection, teammates by name, and the newest files first", async () => {
    const { t, team, owner, member } = await setUp();
    const stranger = await addPerson(t, "Ana Ruiz");
    const connect = (userId: string, name: string) =>
      t.run((ctx) =>
        ctx.db.insert("dropboxConnections", {
          organizationId: team,
          userId,
          accountId: `acc-${userId}`,
          email: `${userId}@studio.test`,
          name,
          accessTokenCipher: "x",
          refreshTokenCipher: "x",
          expiresAt: 0,
          connectedAt: 0,
          autoImport: true,
        }),
      );
    const mineId = await connect(owner.id, "Jordan's Dropbox");
    await connect(member.id, "Sam's Dropbox");
    const seen = await owner.as.run((ctx) =>
      teamConnections(ctx, "dropboxConnections", team, (one) => ({ name: one.name })),
    );
    expect(seen?.mine?._id).toBe(mineId);
    expect(seen?.others).toEqual([{ name: "Sam's Dropbox", memberName: "Sam Park" }]);
    expect(
      await stranger.as.run((ctx) =>
        teamConnections(ctx, "dropboxConnections", team, (one) => one.name),
      ),
    ).toBeNull();

    for (const name of ["a.mp4", "b.mp4", "c.mp4"]) {
      await t.run((ctx) =>
        ctx.db.insert("dropboxImports", {
          organizationId: team,
          connectionId: mineId,
          fileId: name,
          path: `/${name}`,
          name,
          contentHash: name,
          size: 1,
          modifiedAt: 0,
          status: "done",
        }),
      );
    }
    const latest = await t.run((ctx) => latestOnTeam(ctx, "dropboxImports", team, 2));
    expect(latest.map((one) => one.name)).toEqual(["c.mp4", "b.mp4"]);
  });
});
