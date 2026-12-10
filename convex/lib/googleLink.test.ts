import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { addPerson, addTeam, backend } from "../test.setup";
import {
  finishGoogleLink,
  googleAccountRefusal,
  markGoogleSignInLost,
  saveGoogleTokens,
  takeLinkStart,
} from "./googleLink";

// Connecting a Google account, the part Google Meet and Google Drive share: the started
// sign-in, who may connect which account, and keeping its tokens.

const ACCOUNT = {
  googleUserId: "g-1",
  googleEmail: "jordan@example.test",
  googleName: "Jordan Lee",
  accessTokenCipher: "a",
  refreshTokenCipher: "r",
  expiresAt: 0,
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

describe("a started Google sign-in", () => {
  test("is used once, and not at all once it is too old", async () => {
    const { t, team, owner } = await setUp();
    const start = { organizationId: team, userId: owner.id, createdAt: Date.now() };
    await t.run((ctx) => ctx.db.insert("googleDriveLinkStarts", { ...start, nonce: "fresh" }));
    await t.run((ctx) =>
      ctx.db.insert("googleMeetLinkStarts", {
        ...start,
        nonce: "old",
        createdAt: Date.now() - 16 * 60 * 1000,
      }),
    );
    expect(await t.run((ctx) => takeLinkStart(ctx, "googleDriveLinkStarts", "fresh"))).toEqual({
      organizationId: team,
      userId: owner.id,
    });
    expect(await t.run((ctx) => takeLinkStart(ctx, "googleDriveLinkStarts", "fresh"))).toBeNull();
    expect(await t.run((ctx) => takeLinkStart(ctx, "googleMeetLinkStarts", "old"))).toBeNull();
    expect(await t.run((ctx) => ctx.db.query("googleMeetLinkStarts").collect())).toEqual([]);
  });
});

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

describe("a connected account's tokens", () => {
  test("a renewed token is kept and the account works again; a lost one is marked once", async () => {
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

    await t.run((ctx) => saveGoogleTokens(ctx, id, { accessTokenCipher: "a2", expiresAt: 5 }));
    const row = await t.run((ctx) => ctx.db.get(id));
    expect(row).toMatchObject({ accessTokenCipher: "a2", refreshTokenCipher: "r", expiresAt: 5 });
    expect(row?.signInLostAt).toBeUndefined();
  });
});

describe("finishing a Google sign-in", () => {
  const link = (over: Partial<Parameters<typeof finishGoogleLink>[1]> = {}) => ({
    code: "c1",
    redirectUri: "https://site.test/callback",
    granted: () => true,
    fallbackName: "Google account",
    take: async () => ({ organizationId: "team", userId: "user" }),
    save: async () => "connected",
    settingsUrl: (result: string) => `/settings?google=${result}`,
    ...over,
  });

  test("an unknown start, or no Google app, goes back to Settings saying so", async () => {
    const { t } = await setUp();
    expect(await t.action((ctx) => finishGoogleLink(ctx, link({ take: async () => null })))).toBe(
      "/settings?google=expired",
    );
    delete process.env.GOOGLE_MEET_CLIENT_SECRET;
    expect(await t.action((ctx) => finishGoogleLink(ctx, link()))).toBe(
      "/settings?google=not_ready",
    );
  });

  test("Google out of reach is said plainly", async () => {
    const { t } = await setUp();
    vi.stubGlobal("fetch", async () => {
      throw new Error("offline");
    });
    expect(await t.action((ctx) => finishGoogleLink(ctx, link()))).toBe(
      "/settings?google=unreachable",
    );
    vi.unstubAllGlobals();
  });
});
