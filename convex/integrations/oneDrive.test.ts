import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";

// OneDrive files: a member connects their own OneDrive from Settings with the dashboard's
// Microsoft app. The sign-in comes back to the same address as Microsoft 365's, marked as
// a OneDrive one, and is kept apart from a Microsoft 365 connection.

const LOGIN = "https://login.test/common";
const GRAPH = "https://graph.test/v1.0";

type MsUser = { id: string; displayName: string; mail: string | null; userPrincipalName: string };
let codes: Record<string, MsUser> = {};
let tokenScopes: string[] = [];

beforeEach(() => {
  process.env.MICROSOFT_CLIENT_ID = "ms-client-id";
  process.env.MICROSOFT_CLIENT_SECRET = "ms-client-secret";
  process.env.MICROSOFT_LOGIN_URL = LOGIN;
  process.env.MICROSOFT_GRAPH_URL = GRAPH;
  process.env.CONVEX_SITE_URL = "https://site.test";
  process.env.SITE_URL = "https://app.test";
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  codes = {};
  tokenScopes = [];
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const bearer = String(new Headers(init?.headers).get("authorization")).replace("Bearer ", "");
    if (url === `${LOGIN}/oauth2/v2.0/token`) {
      const form = new URLSearchParams(String(init?.body ?? ""));
      tokenScopes.push(form.get("scope") ?? "");
      const code = form.get("code") ?? "";
      if (
        form.get("client_secret") !== "ms-client-secret" ||
        !codes[code] ||
        form.get("redirect_uri") !== "https://site.test/microsoft/callback"
      ) {
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      }
      return Response.json({
        access_token: `access-${code}`,
        refresh_token: "refresh-1",
        expires_in: 3600,
      });
    }
    if (url === `${GRAPH}/me`) {
      const user = codes[bearer.replace("access-", "")];
      return user ? Response.json(user) : new Response("no", { status: 401 });
    }
    return new Response("unknown", { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of [
    "MICROSOFT_CLIENT_ID",
    "MICROSOFT_CLIENT_SECRET",
    "MICROSOFT_LOGIN_URL",
    "MICROSOFT_GRAPH_URL",
    "CONVEX_SITE_URL",
    "SITE_URL",
  ]) {
    delete process.env[key];
  }
});

const JORDAN: MsUser = {
  id: "ms-user-jordan",
  displayName: "Jordan Lee",
  mail: "jordan@salthouse.test",
  userPrincipalName: "jordan@salthouse.onmicrosoft.test",
};

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const member = await addPerson(t, "Maya Ortiz", [team], "member");
  return { t, team, owner, member };
}

/** Plays Microsoft: the person signs in, and Microsoft sends them back with a code. */
async function comeBack(
  t: ReturnType<typeof backend>,
  startUrl: string,
  code: string,
  user: MsUser,
) {
  codes[code] = user;
  const state = new URL(startUrl).searchParams.get("state") ?? "";
  const back = await t.fetch(
    `/microsoft/callback?code=${code}&state=${encodeURIComponent(state)}`,
    {
      method: "GET",
    },
  );
  expect(back.status).toBe(302);
  const location = new URL(back.headers.get("location") ?? "");
  expect(location.pathname).toBe("/settings/integrations/onedrive");
  return location.searchParams.get("onedrive");
}

describe("connecting OneDrive", () => {
  test("a member signs in once and their OneDrive is connected", async () => {
    const { t, team, owner } = await setUp();
    const url = await owner.as.mutation(api.integrations.oneDrive.startLink, {
      organizationId: team,
    });
    const start = new URL(url);
    expect(start.origin + start.pathname).toBe(`${LOGIN}/oauth2/v2.0/authorize`);
    expect(start.searchParams.get("scope")).toBe("offline_access User.Read Files.ReadWrite");
    expect(start.searchParams.get("redirect_uri")).toBe("https://site.test/microsoft/callback");
    expect(start.searchParams.get("state")).toMatch(/^onedrive\./);

    expect(await comeBack(t, url, "c1", JORDAN)).toBe("connected");
    expect(tokenScopes).toEqual(["offline_access User.Read Files.ReadWrite"]);
    const seen = await owner.as.query(api.integrations.oneDrive.forTeam, { organizationId: team });
    expect(seen?.ready).toBe(true);
    expect(seen?.me).toMatchObject({
      name: "Jordan Lee",
      email: "jordan@salthouse.test",
      autoImport: true,
      needsReconnect: false,
    });
    // Kept apart from Microsoft 365 recordings, which stay off.
    const microsoft = await owner.as.query(api.integrations.microsoft.forTeam, {
      organizationId: team,
    });
    expect(microsoft?.me).toBeNull();
    // The tokens are kept encrypted.
    const rows = await t.run((ctx) => ctx.db.query("oneDriveConnections").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0].accessTokenCipher).not.toContain("access-c1");
  });

  test("teammates see whose OneDrive is connected, not its details", async () => {
    const { t, team, owner, member } = await setUp();
    const url = await owner.as.mutation(api.integrations.oneDrive.startLink, {
      organizationId: team,
    });
    await comeBack(t, url, "c1", JORDAN);
    const seen = await member.as.query(api.integrations.oneDrive.forTeam, { organizationId: team });
    expect(seen?.me).toBeNull();
    expect(seen?.others).toEqual([{ name: "Jordan Lee", memberName: "Jordan Lee" }]);
  });

  test("one OneDrive belongs to one team member", async () => {
    const { t, team, owner, member } = await setUp();
    await comeBack(
      t,
      await owner.as.mutation(api.integrations.oneDrive.startLink, { organizationId: team }),
      "c1",
      JORDAN,
    );
    const again = await member.as.mutation(api.integrations.oneDrive.startLink, {
      organizationId: team,
    });
    expect(await comeBack(t, again, "c2", JORDAN)).toBe("taken_here");

    const other = await addTeam(t, "Other Team");
    const outsider = await addPerson(t, "Sam Park", [other], "owner");
    const elsewhere = await outsider.as.mutation(api.integrations.oneDrive.startLink, {
      organizationId: other,
    });
    expect(await comeBack(t, elsewhere, "c3", JORDAN)).toBe("taken");
  });

  test("a sign-in used twice, cancelled or refused says so", async () => {
    const { t, team, owner } = await setUp();
    const url = await owner.as.mutation(api.integrations.oneDrive.startLink, {
      organizationId: team,
    });
    await comeBack(t, url, "c1", JORDAN);
    expect(await comeBack(t, url, "c1", JORDAN)).toBe("expired");

    const state = new URL(
      await owner.as.mutation(api.integrations.oneDrive.startLink, { organizationId: team }),
    ).searchParams.get("state");
    const cancelled = await t.fetch(
      `/microsoft/callback?error=access_denied&state=${encodeURIComponent(state ?? "")}`,
      { method: "GET" },
    );
    expect(new URL(cancelled.headers.get("location") ?? "").searchParams.get("onedrive")).toBe(
      "cancelled",
    );
  });

  test("a refused sign-in logs Microsoft's reason, never the code", async () => {
    const { t, team, owner } = await setUp();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const stateOf = async () =>
      encodeURIComponent(
        new URL(
          await owner.as.mutation(api.integrations.oneDrive.startLink, { organizationId: team }),
        ).searchParams.get("state") ?? "",
      );

    const denied = await t.fetch(
      `/microsoft/callback?error=invalid_request&error_description=AADSTS50011%20bad%20address&state=${await stateOf()}`,
      { method: "GET" },
    );
    expect(new URL(denied.headers.get("location") ?? "").searchParams.get("onedrive")).toBe(
      "refused",
    );
    expect(warn).toHaveBeenLastCalledWith(
      expect.stringMatching(/sign-in refused.*invalid_request.*AADSTS50011 bad address/),
    );

    const badCode = await t.fetch(
      `/microsoft/callback?code=secret-code-1&state=${await stateOf()}`,
      {
        method: "GET",
      },
    );
    expect(new URL(badCode.headers.get("location") ?? "").searchParams.get("onedrive")).toBe(
      "refused",
    );
    expect(warn).toHaveBeenLastCalledWith(
      expect.stringMatching(/token refused.*400 invalid_grant/),
    );
    expect(warn.mock.calls.flat().join(" ")).not.toContain("secret-code-1");
    warn.mockRestore();
  });

  test("it cannot start until the dashboard has a Microsoft app", async () => {
    const { team, owner } = await setUp();
    delete process.env.MICROSOFT_CLIENT_SECRET;
    await expect(
      owner.as.mutation(api.integrations.oneDrive.startLink, { organizationId: team }),
    ).rejects.toThrow(/not set up/);
    const seen = await owner.as.query(api.integrations.oneDrive.forTeam, { organizationId: team });
    expect(seen?.ready).toBe(false);
  });

  test("auto import switches off and on, and disconnecting forgets the OneDrive", async () => {
    const { t, team, owner } = await setUp();
    await comeBack(
      t,
      await owner.as.mutation(api.integrations.oneDrive.startLink, { organizationId: team }),
      "c1",
      JORDAN,
    );
    await owner.as.mutation(api.integrations.oneDrive.setAutoImport, {
      organizationId: team,
      autoImport: false,
    });
    expect(
      (await owner.as.query(api.integrations.oneDrive.forTeam, { organizationId: team }))?.me
        ?.autoImport,
    ).toBe(false);
    await owner.as.mutation(api.integrations.oneDrive.disconnect, { organizationId: team });
    expect(
      (await owner.as.query(api.integrations.oneDrive.forTeam, { organizationId: team }))?.me,
    ).toBeNull();
    expect(await t.run((ctx) => ctx.db.query("oneDriveConnections").collect())).toEqual([]);
  });

  test("Microsoft 365 sign-ins still come back to the Microsoft 365 page", async () => {
    const { t, team, owner } = await setUp();
    const url = await owner.as.mutation(api.integrations.microsoft.startLink, {
      organizationId: team,
    });
    const state = new URL(url).searchParams.get("state");
    const back = await t.fetch(`/microsoft/callback?error=access_denied&state=${state}`, {
      method: "GET",
    });
    expect(new URL(back.headers.get("location") ?? "").pathname).toBe(
      "/settings/integrations/microsoft",
    );
  });
});
