import { describe, expect, test } from "vitest";
import { api, components, internal } from "../_generated/api";
import { encryptSecret } from "../lib/crypto";
import {
  dropboxAccounts,
  expireTokens,
  rpcCalls,
  setUp,
  type SetUp,
  tokenForms,
} from "./dropbox.testkit";

// A Dropbox connected before sign-ins moved to Better Auth: its tokens sit in the row's
// own encrypted columns. team/accountMoves.ts moves them, so nobody connects again.

async function oldConnection(setup: SetUp, userId = setup.owner.id, accountId = "dbid:jordan") {
  const accessTokenCipher = await encryptSecret("access-old");
  const refreshTokenCipher = await encryptSecret("refresh-old");
  return await setup.t.run(async (ctx) => {
    const connectionId = await ctx.db.insert("dropboxConnections", {
      organizationId: setup.team,
      userId,
      accountId,
      email: "jordan@salthouse.test",
      name: "Jordan Lee",
      accessTokenCipher,
      refreshTokenCipher,
      expiresAt: Date.now() + 60 * 60_000,
      connectedAt: Date.now() - 86_400_000,
      autoImport: true,
    });
    await ctx.db.insert("dropboxFolders", {
      organizationId: setup.team,
      connectionId,
      path: "/Raw footage",
      pathLower: "/raw footage",
      cursor: "watch:/Raw footage",
      addedAt: Date.now(),
    });
    return connectionId;
  });
}

const browse = (setup: SetUp) =>
  setup.owner.as.action(api.integrations.dropboxFolders.browse, {
    organizationId: setup.team,
    path: "",
  });

describe("moving Dropbox sign-ins to Better Auth", () => {
  test("an old connection keeps working with no reconnect, and its old columns empty", async () => {
    const setup = await setUp();
    const connectionId = await oldConnection(setup);
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({
      dropbox: 1,
      failed: 0,
    });

    const row = await setup.t.run((ctx) => ctx.db.get(connectionId));
    expect(row).toMatchObject({ autoImport: true, accountId: "dbid:jordan" });
    expect(row?.authAccountId).toBeTruthy();
    expect(row?.accessTokenCipher).toBeUndefined();
    expect(row?.refreshTokenCipher).toBeUndefined();
    expect(row?.expiresAt).toBeUndefined();
    const [linked] = await dropboxAccounts(setup.t);
    expect(linked).toMatchObject({ _id: row?.authAccountId, userId: setup.owner.id });
    expect(linked.accessToken).not.toContain("access-old");

    // The kept access token works as it is, and the watched folder is still there.
    await browse(setup);
    expect(rpcCalls.length).toBeGreaterThan(0);
    const shown = await setup.owner.as.query(api.integrations.dropbox.forTeam, {
      organizationId: setup.team,
    });
    expect(shown?.me).toMatchObject({ needsReconnect: false, folders: [{ path: "/Raw footage" }] });

    // Once it runs out, the moved refresh token renews it.
    await expireTokens(setup.t);
    await browse(setup);
    const renewal = tokenForms.find((form) => form.get("grant_type") === "refresh_token");
    expect(renewal?.get("refresh_token")).toBe("refresh-old");
  });

  test("running it again moves nothing more", async () => {
    const setup = await setUp();
    await oldConnection(setup);
    await setup.t.action(internal.team.accountMoves.run, {});
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({
      dropbox: 0,
      failed: 0,
    });
    expect(await dropboxAccounts(setup.t)).toHaveLength(1);
  });

  test("a Dropbox already linked to someone else's account is removed, folders and all", async () => {
    const setup = await setUp();
    await oldConnection(setup, setup.member.id);
    await setup.t.action(internal.team.accountMoves.run, {});
    // The owner's old row for the same Dropbox finds it held by the member.
    const ownerRow = await oldConnection(setup);
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({
      dropbox: 0,
      failed: 0,
      removed: 1,
    });
    expect(await setup.t.run((ctx) => ctx.db.get(ownerRow))).toBeNull();
    const folders = await setup.t.run((ctx) =>
      ctx.db
        .query("dropboxFolders")
        .withIndex("by_connection", (q) => q.eq("connectionId", ownerRow))
        .collect(),
    );
    expect(folders).toHaveLength(0);
    // The member's moved connection stays, and the next run has nothing left to remove.
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({ removed: 0 });
    const left = await setup.t.run((ctx) => ctx.db.query("dropboxConnections").collect());
    expect(left.map((row) => row.userId)).toEqual([setup.member.id]);
  });

  test("one row that cannot be moved does not stop the others", async () => {
    const setup = await setUp();
    const broken = await oldConnection(setup, setup.member.id, "dbid:broken");
    await setup.t.run((ctx) => ctx.db.patch(broken, { accessTokenCipher: "not-a-cipher" }));
    const good = await oldConnection(setup);
    expect(await setup.t.action(internal.team.accountMoves.run, {})).toMatchObject({
      dropbox: 1,
      failed: 1,
      removed: 1,
    });
    expect((await setup.t.run((ctx) => ctx.db.get(good)))?.authAccountId).toBeTruthy();
    expect(await setup.t.run((ctx) => ctx.db.get(broken))).toBeNull();
  });

  test("a newer sign-in on the account keeps its tokens", async () => {
    const setup = await setUp();
    // The member connected again after the deploy, before the move ran.
    const accountId = await setup.t.run(async (ctx) => {
      const created = (await ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "account",
          data: {
            providerId: "dropbox",
            accountId: "dbid:jordan",
            userId: setup.owner.id,
            accessToken: "fresh-access",
            refreshToken: "fresh-refresh",
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
        },
      })) as { _id: string };
      return created._id;
    });
    const connectionId = await oldConnection(setup);
    await setup.t.action(internal.team.accountMoves.run, {});
    expect((await setup.t.run((ctx) => ctx.db.get(connectionId)))?.authAccountId).toBe(accountId);
    const [linked] = await dropboxAccounts(setup.t);
    expect(linked).toMatchObject({ accessToken: "fresh-access", refreshToken: "fresh-refresh" });
  });
});
