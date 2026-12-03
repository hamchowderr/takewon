import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { GOOGLE_DRIVE_SCOPES, grantedDrive, pickDriveFile } from "./lib/googleDrive";
import { addPerson, addTeam, backend } from "./test.setup";
import { connectToolkit } from "./test.toolkit";

// Google Drive, connected from Settings through the same Google app (and return address)
// as Google Meet, so nobody enters keys.

const G = "https://google.test";

type GoogleUser = { sub: string; email: string; name: string };
let codes: Record<string, GoogleUser> = {};
let granted = GOOGLE_DRIVE_SCOPES.join(" ");
let refreshWorks = true;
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
  refreshWorks = true;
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
        return refreshWorks
          ? Response.json({ access_token: "access-renewed", expires_in: 3599 })
          : Response.json({ error: "invalid_grant" }, { status: 400 });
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
    "GOOGLE_DRIVE_OFF",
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

/** Plays Google: the person signs in, and Google sends them back with a code. */
async function comeBack(
  t: ReturnType<typeof backend>,
  startUrl: string,
  code: string,
  user: GoogleUser,
) {
  codes[code] = user;
  const state = new URL(startUrl).searchParams.get("state") ?? "";
  const back = await t.fetch(
    `/google-meet/callback?code=${code}&state=${encodeURIComponent(state)}`,
    { method: "GET" },
  );
  expect(back.status).toBe(302);
  const location = new URL(back.headers.get("location") ?? "");
  expect(location.pathname).toBe("/settings/integrations/google-drive");
  return location.searchParams.get("drive");
}

async function connect(setup: Awaited<ReturnType<typeof setUp>>, user = JORDAN, code = "c1") {
  const url = await setup.owner.as.mutation(api.googleDrive.startLink, {
    organizationId: setup.team,
  });
  return await comeBack(setup.t, url, code, user);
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
    const url = await setup.owner.as.mutation(api.googleDrive.startLink, {
      organizationId: setup.team,
    });
    const start = new URL(url);
    expect(start.origin + start.pathname).toBe(`${G}/o/oauth2/v2/auth`);
    expect(start.searchParams.get("client_id")).toBe("google-client-id");
    expect(start.searchParams.get("redirect_uri")).toBe("https://site.test/google-meet/callback");
    expect(start.searchParams.get("scope")).toContain("auth/drive.readonly");
    expect(start.searchParams.get("scope")).toContain("auth/drive.file");
    expect(start.searchParams.get("state")).toMatch(/^drive\./);

    expect(await comeBack(setup.t, url, "c1", JORDAN)).toBe("connected");
    const view = await setup.owner.as.query(api.googleDrive.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.ready).toBe(true);
    expect(view?.me).toMatchObject({
      googleName: "Jordan Lee",
      googleEmail: JORDAN.email,
      autoImport: true,
      signInLost: false,
    });
    const memberView = await setup.member.as.query(api.googleDrive.forTeam, {
      organizationId: setup.team,
    });
    expect(memberView?.me).toBeNull();
    expect(memberView?.others).toEqual([{ googleName: "Jordan Lee", memberName: "Jordan Lee" }]);

    const [row] = await setup.t.run((ctx) => ctx.db.query("googleDriveConnections").collect());
    expect(row.accessTokenCipher).not.toContain("access-c1");
    expect(row.refreshTokenCipher).not.toContain("refresh-1");
    // Google Meet is a separate connection and stays untouched.
    expect(await setup.t.run((ctx) => ctx.db.query("googleMeetConnections").collect())).toEqual([]);
  });

  test("a sign-in that is unknown, cancelled, missing access, or on another team is refused", async () => {
    const setup = await setUp();
    const madeUp = await setup.t.fetch("/google-meet/callback?code=c9&state=drive.nope", {
      method: "GET",
    });
    expect(new URL(madeUp.headers.get("location")!).searchParams.get("drive")).toBe("expired");
    const closed = await setup.t.fetch("/google-meet/callback?error=access_denied&state=drive.x", {
      method: "GET",
    });
    expect(new URL(closed.headers.get("location")!).searchParams.get("drive")).toBe("cancelled");

    // The person unticked "see your files" on Google's page: nothing is kept, Google is told.
    granted = "openid email profile https://www.googleapis.com/auth/drive.file";
    expect(await connect(setup)).toBe("missing_access");
    expect(await setup.t.run((ctx) => ctx.db.query("googleDriveConnections").collect())).toEqual(
      [],
    );
    expect(revoked).toEqual(["refresh-1"]);

    granted = GOOGLE_DRIVE_SCOPES.join(" ");
    await connect(setup);
    const otherTeam = await addTeam(setup.t, "Other Studio");
    const stranger = await addPerson(setup.t, "Sam Park", [otherTeam]);
    const url = await stranger.as.mutation(api.googleDrive.startLink, {
      organizationId: otherTeam,
    });
    expect(await comeBack(setup.t, url, "c2", JORDAN)).toBe("taken");
  });

  test("with no Google app on the dashboard, there is nothing to press", async () => {
    const setup = await setUp();
    delete process.env.GOOGLE_MEET_CLIENT_SECRET;
    const view = await setup.owner.as.query(api.googleDrive.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.ready).toBe(false);
    await expect(
      setup.owner.as.mutation(api.googleDrive.startLink, { organizationId: setup.team }),
    ).rejects.toThrow("not set up");
  });

  test("switched off on a dashboard waiting for Google's approval, Drive is hidden", async () => {
    const setup = await setUp();
    process.env.GOOGLE_DRIVE_OFF = "true";
    const view = await setup.owner.as.query(api.googleDrive.forTeam, {
      organizationId: setup.team,
    });
    expect(view).toMatchObject({ ready: false, hidden: true });
    await expect(
      setup.owner.as.mutation(api.googleDrive.startLink, { organizationId: setup.team }),
    ).rejects.toThrow("not set up");
  });

  test("disconnecting forgets the Drive and tells Google", async () => {
    const setup = await setUp();
    await connect(setup);
    await setup.owner.as.mutation(api.googleDrive.disconnect, { organizationId: setup.team });
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await setup.t.run((ctx) => ctx.db.query("googleDriveConnections").collect())).toEqual(
      [],
    );
    expect(revoked).toEqual(["refresh-1"]);
  });

  test("a sign-in Google stopped accepting is marked, and connecting again clears it", async () => {
    const setup = await setUp();
    await connect(setup);
    const [row] = await setup.t.run((ctx) => ctx.db.query("googleDriveConnections").collect());
    await setup.t.run((ctx) => ctx.db.patch(row._id, { expiresAt: Date.now() }));
    refreshWorks = false;
    const { accessTokenFor } = await import("./googleDrive");
    await expect(setup.t.action(async (ctx) => await accessTokenFor(ctx, row._id))).rejects.toThrow(
      "Connect Google Drive again",
    );
    const view = await setup.owner.as.query(api.googleDrive.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.me?.signInLost).toBe(true);

    refreshWorks = true;
    expect(await connect(setup, JORDAN, "c3")).toBe("connected");
    const again = await setup.owner.as.query(api.googleDrive.forTeam, {
      organizationId: setup.team,
    });
    expect(again?.me?.signInLost).toBe(false);
  });
});
