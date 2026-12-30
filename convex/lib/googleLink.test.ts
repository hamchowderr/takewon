import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { addPerson, addTeam, backend } from "../test.setup";
import {
  googleAccountRefusal,
  markGoogleSignInLost,
  replacedAccount,
  scopeText,
} from "./googleLink";

// Connecting a Google account, the part Google Meet and Google Drive share: who may
// connect which account, and what happens to its linked sign-in.

const ACCOUNT = {
  googleUserId: "g-1",
  googleEmail: "jordan@example.test",
  googleName: "Jordan Lee",
  authAccountId: "acct-1",
  connectedAt: 0,
  autoImport: true,
};

beforeEach(() => {
  process.env.GOOGLE_MEET_CLIENT_ID = "google-client-id";
  process.env.GOOGLE_MEET_CLIENT_SECRET = "google-client-secret";
});

afterEach(() => {
  vi.useRealTimers();
});

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Studio");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const member = await addPerson(t, "Sam Park", [team]);
  return { t, team, owner, member };
}

describe("who may connect a Google account", () => {
  test("a member, once per account, on one team", async () => {
    const { t, team, owner, member } = await setUp();
    const stranger = await addPerson(t, "Ana Ruiz");
    const ask = (userId: string, organizationId = team) =>
      t.run((ctx) =>
        googleAccountRefusal(ctx, "googleDriveConnections", {
          organizationId,
          userId,
          googleUserId: "g-1",
        }),
      );
    expect(await ask(stranger.id)).toBe("not_member");
    expect(await ask(owner.id)).toBeNull();

    await t.run((ctx) =>
      ctx.db.insert("googleDriveConnections", {
        ...ACCOUNT,
        organizationId: team,
        userId: owner.id,
      }),
    );
    expect(await ask(owner.id)).toBeNull();
    expect(await ask(member.id)).toBe("taken_here");
    const other = await addTeam(t, "Other Studio");
    const elsewhere = await addPerson(t, "Lee Chen", [other]);
    expect(await ask(elsewhere.id, other)).toBe("taken");
  });
});

describe("a connected account's sign-in", () => {
  test("a lost sign-in is marked once", async () => {
    const { t, team, owner } = await setUp();
    const id = await t.run((ctx) =>
      ctx.db.insert("googleMeetConnections", {
        ...ACCOUNT,
        organizationId: team,
        userId: owner.id,
        watchFrom: 0,
      }),
    );
    await t.run((ctx) => markGoogleSignInLost(ctx, id));
    const lost = (await t.run((ctx) => ctx.db.get(id)))?.signInLostAt;
    expect(lost).toBeTypeOf("number");
    await t.run((ctx) => markGoogleSignInLost(ctx, id));
    expect((await t.run((ctx) => ctx.db.get(id)))?.signInLostAt).toBe(lost);
  });

  test("connecting another Google account hands back the one it replaced", () => {
    expect(replacedAccount(null, "acct-2")).toEqual({});
    expect(replacedAccount({ authAccountId: "acct-2" }, "acct-2")).toEqual({});
    expect(replacedAccount({}, "acct-2")).toEqual({});
    expect(replacedAccount({ authAccountId: "acct-1" }, "acct-2")).toEqual({
      replaced: "acct-1",
    });
  });

  test("scopes read the same as Better Auth stores them and as Google sends them", () => {
    expect(scopeText("openid,email, https://x/drive")).toBe("openid email https://x/drive");
    expect(scopeText("openid email")).toBe("openid email");
    expect(scopeText(null)).toBe("");
  });
});
