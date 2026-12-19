// Shared setup for the microsoftTeams tests: the stand-ins for outside services and the
// steps most tests start with. Not a function module: the dotted name keeps it out of deploys.
import { afterEach, beforeEach, expect, vi } from "vitest";
import { api } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";

// The agent in Microsoft Teams: an owner links the team's Microsoft organization by
// signing in with Microsoft, members are known by their Microsoft account, the agent
// server finds who wrote and acts as them, and alerts post to a channel the team picks.

export const SECRET = "the-agent-shared-secret-of-at-least-32-chars";
export const TENANT = "11111111-2222-3333-4444-555555555555";
export const OTHER_TENANT = "99999999-2222-3333-4444-555555555555";
export const SERVICE = "https://smba.trafficmanager.net/amer";
export const TEAM_ID = "19:team-general@thread.tacv2";

type MsUser = { id: string; displayName: string; tid: string };
export let codes: Record<string, MsUser> = {};
export let posted: { url: string; method: string; body: Record<string, unknown> }[] = [];
export let started: { url: string; body: Record<string, unknown> }[] = [];
let notInstalled = false;
export const GLOBAL = "https://smba.trafficmanager.net/teams/";

function base64url(value: string | Uint8Array) {
  return Buffer.from(value).toString("base64url");
}

export function idToken(claims: object) {
  return `${base64url("{}")}.${base64url(JSON.stringify(claims))}.sig`;
}

/** Microsoft's sign-in and Graph, for the people in `codes`. Null for other addresses. */
function microsoftAnswer(url: string, auth: string, init?: RequestInit): Response | null {
  const signedIn = codes[auth.replace("Bearer access-", "")];
  if (url === "https://login.test/common/oauth2/v2.0/token") {
    const form = new URLSearchParams(String(init?.body ?? ""));
    const found = codes[form.get("code") ?? ""];
    if (!found || form.get("client_secret") !== "a-microsoft-secret") {
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    return Response.json({
      access_token: `access-${form.get("code")}`,
      id_token: idToken({ tid: found.tid, oid: found.id }),
    });
  }
  if (url === "https://graph.test/v1.0/me") {
    return signedIn
      ? Response.json({ id: signedIn.id, displayName: signedIn.displayName })
      : new Response("no", { status: 401 });
  }
  if (url.startsWith("https://graph.test/v1.0/organization")) {
    return Response.json({ value: [{ id: signedIn?.tid, displayName: "Salt House Media" }] });
  }
  return null;
}

/** The Teams bot service: its sign-in, the team, its channels and conversations. */
function botAnswer(url: string, auth: string, init?: RequestInit): Response | null {
  const body = () => JSON.parse(String(init?.body ?? "{}"));
  if (url === "https://login.test/botframework.com/oauth2/v2.0/token") {
    const form = new URLSearchParams(String(init?.body ?? ""));
    return form.get("client_secret") === "a-bot-password"
      ? Response.json({ access_token: "bot-token" })
      : Response.json({ error: "invalid_client" }, { status: 401 });
  }
  const team = `${SERVICE}/v3/teams/${encodeURIComponent(TEAM_ID)}`;
  if (url === team || url === `${team}/conversations`) {
    if (auth !== "Bearer bot-token") return new Response("no", { status: 401 });
    return url === team
      ? Response.json({ id: TEAM_ID, name: "Video team" })
      : Response.json({
          conversations: [
            { id: TEAM_ID, name: null },
            { id: "19:edits@thread.tacv2", name: "Edits" },
          ],
        });
  }
  // Teams opening a member's 1:1 chat with the bot, from their Microsoft account.
  if (url === `${SERVICE}/v3/conversations` || url === `${GLOBAL}v3/conversations`) {
    const asked = body();
    started.push({ url, body: asked });
    if (notInstalled) return Response.json({ error: { code: "Forbidden" } }, { status: 403 });
    return Response.json({ id: `a:chat-${asked.members[0].id}` });
  }
  if (
    url.startsWith(`${GLOBAL}v3/conversations/`) ||
    url.startsWith(`${SERVICE}/v3/conversations/`)
  ) {
    posted.push({ url, method: init?.method ?? "GET", body: body() });
    return Response.json({ id: `activity-${posted.length}` });
  }
  return null;
}

beforeEach(() => {
  process.env.MASTRA_JWT_SECRET = SECRET;
  process.env.MICROSOFT_CLIENT_ID = "c4d4ec4e-0000-0000-0000-000000000001";
  process.env.MICROSOFT_CLIENT_SECRET = "a-microsoft-secret";
  process.env.MICROSOFT_LOGIN_URL = "https://login.test/common";
  process.env.MICROSOFT_GRAPH_URL = "https://graph.test/v1.0";
  process.env.TEAMS_APP_ID = "c4d4ec4e-0000-0000-0000-000000000001";
  process.env.TEAMS_APP_PASSWORD = "a-bot-password";
  process.env.TEAMS_LOGIN_URL = "https://login.test";
  process.env.CONVEX_SITE_URL = "https://site.test";
  codes = {};
  posted = [];
  started = [];
  notInstalled = false;
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get("authorization") ?? "";
    return (
      microsoftAnswer(url, auth, init) ??
      botAnswer(url, auth, init) ??
      new Response("unknown", { status: 404 })
    );
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const key of [
    "MASTRA_JWT_SECRET",
    "MICROSOFT_CLIENT_ID",
    "MICROSOFT_CLIENT_SECRET",
    "MICROSOFT_LOGIN_URL",
    "MICROSOFT_GRAPH_URL",
    "TEAMS_APP_ID",
    "TEAMS_APP_PASSWORD",
    "TEAMS_LOGIN_URL",
    "CONVEX_SITE_URL",
    "TAKEWON_EDITION",
    "TEAMS_STORE_URL",
  ]) {
    delete process.env[key];
  }
});

export async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const member = await addPerson(t, "Maya Ortiz", [team], "member");
  return { t, team, owner, member };
}

/** Plays Microsoft: the person signs in, and Microsoft sends them back with a code. */
export async function comeBack(
  t: ReturnType<typeof backend>,
  startUrl: string,
  code: string,
  user: MsUser,
) {
  codes[code] = user;
  const state = new URL(startUrl).searchParams.get("state");
  const back = await t.fetch(`/microsoft/callback?code=${code}&state=${state}`, { method: "GET" });
  expect(back.status).toBe(302);
  const location = new URL(back.headers.get("location") ?? "");
  expect(location.pathname).toBe("/settings/integrations/teams");
  return location.searchParams.get("teams");
}

export async function agentToken(secret = SECRET) {
  const iat = Math.floor(Date.now() / 1000);
  const body = `${base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${base64url(
    JSON.stringify({ sub: "agent-server", aud: "takewon-dashboard", iat, exp: iat + 300 }),
  )}`;
  const { createHmac } = await import("node:crypto");
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}

export async function askPerson(t: ReturnType<typeof backend>, body: object, secret = SECRET) {
  return await t.fetch("/teams/person", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${await agentToken(secret)}`,
    },
    body: JSON.stringify(body),
  });
}

export const JORDAN: MsUser = { id: "aad-jordan", displayName: "Jordan Lee", tid: TENANT };
export const MAYA: MsUser = { id: "aad-maya", displayName: "Maya Ortiz", tid: TENANT };

export async function linkOrganization(setup: Awaited<ReturnType<typeof setUp>>, code = "c1") {
  const url = await setup.owner.as.mutation(api.integrations.microsoftTeams.startLink, {
    organizationId: setup.team,
    kind: "organization",
  });
  expect(await comeBack(setup.t, url, code, JORDAN)).toBe("added");
}

/** For tests in other files, which cannot reassign `posted` themselves. */
export function setPosted(value: typeof posted) {
  posted = value;
}

/** For tests in other files, which cannot reassign `notInstalled` themselves. */
export function setNotInstalled(value: typeof notInstalled) {
  notInstalled = value;
}
