import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { GOOGLE_DRIVE_SCOPES, grantedDrive, pickDriveFile } from "../lib/googleDrive";
import { beginGoogle, googleBack, linkGoogle } from "../lib/googleLink.testkit";
import { expireLinked, linkedAccounts } from "../lib/linkAccount.testkit";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit } from "../test.toolkit";

// Google Drive, connected from Settings through the same Google app (and return address)
// as Google Meet, so nobody enters keys.

const G = "https://google.test";

type GoogleUser = { sub: string; email: string; name: string };
let codes: Record<string, GoogleUser> = {};
let granted = GOOGLE_DRIVE_SCOPES.join(" ");
/** How Google answers a renewal: 200 renews, 400 refuses the sign-in, 503 is down. */
let refreshAnswer = 200;
let revoked: string[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  process.env.GOOGLE_MEET_CLIENT_ID = "google-client-id";
  process.env.GOOGLE_MEET_CLIENT_SECRET = "google-client-secret";
  process.env.GOOGLE_MEET_STAND_IN_URL = G;
  process.env.CONVEX_SITE_URL = "https://site.test";
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  codes = {};
  granted = GOOGLE_DRIVE_SCOPES.join(" ");
  refreshAnswer = 200;
  revoked = [];
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const bearer = String(new Headers(init?.headers).get("authorization")).replace("Bearer ", "");
    if (url.href === `${G}/token`) {
      const form = new URLSearchParams(String(init?.body ?? ""));
      if (form.get("client_secret") !== "google-client-secret") {
        return Response.json({ error: "invalid_client" }, { status: 401 });
      }
      if (form.get("grant_type") === "refresh_token") {
        if (refreshAnswer === 503) return new Response("down", { status: 503 });
        return refreshAnswer === 200
          ? Response.json({ access_token: "access-renewed", expires_in: 3599 })
          : Response.json({ error: "invalid_grant" }, { status: refreshAnswer });
      }
      if (
        !codes[form.get("code") ?? ""] ||
        form.get("redirect_uri") !== "https://site.test/google-meet/callback"
      ) {
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      }
      return Response.json({
        access_token: `access-${form.get("code")}`,
        refresh_token: "refresh-1",
        expires_in: 3599,
        scope: granted,
      });
    }
    if (url.href === `${G}/revoke`) {
      revoked.push(new URLSearchParams(String(init?.body ?? "")).get("token") ?? "");
      return Response.json({});
    }
    if (url.href === `${G}/v1/userinfo`) {
      const code = bearer.replace("access-", "");
      return codes[code] ? Response.json(codes[code]) : new Response("no", { status: 401 });
    }
    return new Response("unknown", { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const key of [
    "GOOGLE_MEET_CLIENT_ID",
    "GOOGLE_MEET_CLIENT_SECRET",
    "GOOGLE_MEET_STAND_IN_URL",
    "CONVEX_SITE_URL",
  ]) {
    delete process.env[key];
  }
});

const JORDAN: GoogleUser = {
  sub: "google-jordan",
  email: "jordan@salthouse.test",
  name: "Jordan Lee",
};

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const member = await addPerson(t, "Maya Ortiz", [team], "member");
  await connectToolkit(t, team, owner.id);
  return { t, team, owner, member };
}

async function connect(setup: Awaited<ReturnType<typeof setUp>>, user = JORDAN, code = "c1") {
  codes[code] = user;
  return await linkGoogle(setup.t, {
    person: setup.owner,
    team: setup.team,
    service: "drive",
    code,
  });
}

describe("reading Drive's answers", () => {
  test("only videos, sounds and pictures with contents are brought in", () => {
    const base = { id: "f1", name: "clip.mp4", size: "2048", modifiedTime: "2026-12-01T10:00:00Z" };
    expect(
      pickDriveFile({ ...base, mimeType: "video/mp4", md5Checksum: "abc", parents: ["p"] }),
    ).toMatchObject({
      fileId: "f1",
      kind: "video",
      size: 2048,
      contentHash: "abc",
      parents: ["p"],
    });
    expect(pickDriveFile({ ...base, mimeType: "audio/mpeg" })?.kind).toBe("audio");
    expect(pickDriveFile({ ...base, mimeType: "application/vnd.google-apps.folder" })).toBeNull();
    expect(pickDriveFile({ ...base, mimeType: "application/vnd.google-apps.video" })).toBeNull();
    expect(pickDriveFile({ ...base, mimeType: "application/pdf" })).toBeNull();
    expect(pickDriveFile({ ...base, mimeType: "video/mp4", trashed: true })).toBeNull();
    expect(pickDriveFile({ ...base, mimeType: "video/mp4", size: undefined })).toBeNull();
  });

  test("both Drive scopes must be granted", () => {
    expect(grantedDrive(GOOGLE_DRIVE_SCOPES.join(" "))).toBe(true);
    expect(grantedDrive("openid https://www.googleapis.com/auth/drive.file")).toBe(false);
  });
});

describe("connecting Google Drive", () => {
  test("one click: the dashboard's Google app asks for Drive, and Settings shows the account", async () => {
    const setup = await setUp();
    const begun = await beginGoogle(setup.t, setup.owner, "drive");
    const start = new URL(begun.url);
    expect(start.origin + start.pathname).toBe(`${G}/o/oauth2/v2/auth`);
    expect(start.searchParams.get("client_id")).toBe("google-client-id");
    expect(start.searchParams.get("redirect_uri")).toBe("https://site.test/google-meet/callback");
    expect(start.searchParams.get("scope")).toContain("auth/drive.readonly");
    expect(start.searchParams.get("scope")).toContain("auth/drive.file");
    expect(start.searchParams.get("access_type")).toBe("offline");
    expect(start.searchParams.get("prompt")).toBe("consent");
    expect(start.searchParams.get("include_granted_scopes")).toBe("true");

    codes.c1 = JORDAN;
    const back = { person: setup.owner, team: setup.team, service: "drive" as const };
    expect(await googleBack(setup.t, begun, { ...back, query: "code=c1" })).toBe("connected");
    const view = await setup.owner.as.query(api.integrations.googleDrive.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.ready).toBe(true);
    expect(view?.me).toMatchObject({
      googleName: "Jordan Lee",
      googleEmail: JORDAN.email,
      autoImport: true,
      signInLost: false,
    });
    const memberView = await setup.member.as.query(api.integrations.googleDrive.forTeam, {
      organizationId: setup.team,
    });
    expect(memberView?.me).toBeNull();
    expect(memberView?.others).toEqual([{ googleName: "Jordan Lee", memberName: "Jordan Lee" }]);

    // Better Auth holds the sign-in, encrypted; the row points at it.
    const [row] = await setup.t.run((ctx) => ctx.db.query("googleDriveConnections").collect());
    const [linked] = await linkedAccounts(setup.t, "google-workspace");
    expect(row.authAccountId).toBe(linked._id);
    expect(row.accessTokenCipher).toBeUndefined();
    expect(linked.accountId).toBe(JORDAN.sub);
    expect(linked.accessToken).not.toContain("access-c1");
    expect(linked.refreshToken).not.toContain("refresh-1");
    // Google Meet is a separate connection and stays untouched.
    expect(await setup.t.run((ctx) => ctx.db.query("googleMeetConnections").collect())).toEqual([]);
  });

  test("a sign-in that is reused, cancelled, missing access, or on another team is refused", async () => {
    const setup = await setUp();
    // A state Better Auth never gave lands on its own error page.
    const begun = await beginGoogle(setup.t, setup.owner, "drive");
    const back = { person: setup.owner, team: setup.team, service: "drive" as const };
    codes.c9 = JORDAN;
    const madeUp = { ...begun, url: `${begun.url.split("?")[0]}?state=nope` };
    expect(await googleBack(setup.t, madeUp, { ...back, query: "code=c9" })).toBeNull();
    // Closed on Google's page.
    const closed = await beginGoogle(setup.t, setup.owner, "drive");
    expect(await googleBack(setup.t, closed, { ...back, query: "error=access_denied" })).toBe(
      "refused",
    );

    // The person unticked "see your files" on Google's page: nothing is kept, Google is told.
    granted = "openid email profile https://www.googleapis.com/auth/drive.file";
    expect(await connect(setup)).toBe("missing_access");
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await setup.t.run((ctx) => ctx.db.query("googleDriveConnections").collect())).toEqual(
      [],
    );
    expect(revoked).toEqual(["access-c1"]);
    expect(await linkedAccounts(setup.t, "google-workspace")).toEqual([]);

    granted = GOOGLE_DRIVE_SCOPES.join(" ");
    expect(await connect(setup, JORDAN, "c2")).toBe("connected");
    // Someone else's Google account cannot be linked to another person.
    const otherTeam = await addTeam(setup.t, "Other Studio");
    const stranger = await addPerson(setup.t, "Sam Park", [otherTeam]);
    codes.c3 = JORDAN;
    expect(
      await linkGoogle(setup.t, {
        person: stranger,
        team: otherTeam,
        service: "drive",
        code: "c3",
      }),
    ).toBe("refused");
    // The same person on another team: one Drive has one home.
    await setup.t.run(async (ctx) => {
      const { components } = await import("../_generated/api");
      await ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "member",
          data: {
            organizationId: otherTeam,
            userId: setup.owner.id,
            role: "member",
            createdAt: Date.now(),
          },
        } as never,
      });
    });
    codes.c4 = JORDAN;
    expect(
      await linkGoogle(setup.t, {
        person: setup.owner,
        team: otherTeam,
        service: "drive",
        code: "c4",
      }),
    ).toBe("taken");
  });

  test("with no Google app on the dashboard, there is nothing to press", async () => {
    const setup = await setUp();
    delete process.env.GOOGLE_MEET_CLIENT_SECRET;
    const view = await setup.owner.as.query(api.integrations.googleDrive.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.ready).toBe(false);
    expect(
      await setup.owner.as.action(api.integrations.googleDrive.attach, {
        organizationId: setup.team,
      }),
    ).toBe("not_ready");
  });

  test("disconnecting forgets the Drive and tells Google", async () => {
    const setup = await setUp();
    await connect(setup);
    await setup.owner.as.mutation(api.integrations.googleDrive.disconnect, {
      organizationId: setup.team,
    });
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await setup.t.run((ctx) => ctx.db.query("googleDriveConnections").collect())).toEqual(
      [],
    );
    expect(revoked).toEqual(["access-c1"]);
    expect(await linkedAccounts(setup.t, "google-workspace")).toEqual([]);
  });

  test("a sign-in Google refuses is marked; Google being down is not", async () => {
    const setup = await setUp();
    await connect(setup);
    const [row] = await setup.t.run((ctx) => ctx.db.query("googleDriveConnections").collect());
    const { accessTokenFor } = await import("../lib/googleDriveApp/tokens");
    const token = () => setup.t.action(async (ctx) => await accessTokenFor(ctx, row._id));
    const signInLost = async () =>
      (
        await setup.owner.as.query(api.integrations.googleDrive.forTeam, {
          organizationId: setup.team,
        })
      )?.me?.signInLost;

    await expireLinked(setup.t, "google-workspace");
    refreshAnswer = 503;
    await expect(token()).rejects.toThrow("could not be reached");
    expect(await signInLost()).toBe(false);

    refreshAnswer = 400;
    await expect(token()).rejects.toThrow("Connect Google Drive again");
    expect(await signInLost()).toBe(true);

    refreshAnswer = 200;
    expect(await connect(setup, JORDAN, "c3")).toBe("connected");
    expect(await signInLost()).toBe(false);
    await expireLinked(setup.t, "google-workspace");
    expect(await token()).toBe("access-renewed");
  });
});
