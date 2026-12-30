// Shared setup for the zoom tests: the stand-ins for outside services and the
// steps most tests start with. Not a function module: the dotted name keeps it out of deploys.
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { api } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit } from "../test.toolkit";
import { ZOOM, ZOOM_ACCOUNT } from "../lib/linkProviders/shared";
import { type Begun, beginLink, DASHBOARD } from "../lib/linkAccount.testkit";

// Zoom meetings brought in by themselves: a member connects their Zoom from Settings,
// Zoom says when a cloud recording is finished, and the team's toolkit streams the file
// from Zoom into the team's folder, where it becomes an upload like any other.

export const SECRET = "zoom-webhook-secret-token";

export type ZoomUser = { id: string; account_id: string; email: string; display_name: string };
export let codes: Record<string, ZoomUser> = {};
export let refreshes = 0;
// Refresh answers Zoom gives: a status other than 200 makes renewing fail with it.
export let refreshStatus = 200;
// The tokens revoked with Zoom.
export let revoked: string[] = [];
export let toolkitCalls: { url: string; body: Record<string, unknown> }[] = [];
export let recordings: unknown[] = [];
let accountRecordings: unknown[] = [];
let adminRecordingsRefused = false;
// Which app's keys each sign-in code was traded with.
export let tradedWith: Record<string, string> = {};
// Which app each sign-in code was given to: Zoom trades a code only with that app's keys.
let issuedTo: Record<string, string> = {};
export const ACCOUNT_SECRET = "zoom-account-webhook-secret-token";
const PERSON_AUTH = `Basic ${btoa("zoom-client-id:zoom-client-secret")}`;
const ACCOUNT_AUTH = `Basic ${btoa("zoom-account-client-id:zoom-account-client-secret")}`;

/** Zoom refreshing refresh-1, or refusing a refresh token it no longer accepts. */
function refreshAnswer(form: URLSearchParams): Response {
  // Zoom refuses a refresh token it no longer accepts as invalid_grant.
  const refused = () =>
    Response.json({ reason: "Invalid Token!", error: "invalid_grant" }, { status: 400 });
  if (form.get("refresh_token") !== "refresh-1") return refused();
  if (refreshStatus === 400) return refused();
  if (refreshStatus !== 200) return new Response("no", { status: refreshStatus });
  refreshes++;
  return Response.json({ access_token: "access-2", refresh_token: "refresh-2", expires_in: 3600 });
}

/** Zoom trading a sign-in code, only with the keys of the app it was given to. */
function codeAnswer(form: URLSearchParams, auth: string): Response {
  const code = form.get("code") ?? "";
  const keysOf: Record<string, string> = { person: PERSON_AUTH, account: ACCOUNT_AUTH };
  if (
    !codes[code] ||
    (issuedTo[code] && keysOf[issuedTo[code]] !== auth) ||
    form.get("redirect_uri") !== "https://site.test/zoom/callback"
  ) {
    return Response.json({ error: "invalid_grant" }, { status: 400 });
  }
  return Response.json({
    access_token: `access-${code}`,
    refresh_token: "refresh-1",
    expires_in: 3600,
  });
}

/** Zoom's token endpoint: a code from `codes` traded once, or refresh-1 refreshed. */
function tokenAnswer(init?: RequestInit): Response {
  const auth = new Headers(init?.headers).get("authorization");
  if (auth !== PERSON_AUTH && auth !== ACCOUNT_AUTH) return new Response("no", { status: 401 });
  const form = new URLSearchParams(String(init?.body ?? ""));
  tradedWith[form.get("code") ?? form.get("refresh_token") ?? ""] =
    auth === ACCOUNT_AUTH ? "account" : "person";
  return form.get("grant_type") === "refresh_token" ? refreshAnswer(form) : codeAnswer(form, auth);
}

/** Zoom's API: who signed in, the account's users, and each one's recordings. */
function apiAnswer(url: string, init?: RequestInit): Response | null {
  const api = "https://api.zoom.test/v2";
  if (url === `${api}/users/me`) {
    const auth = String(new Headers(init?.headers).get("authorization"));
    const code = auth.replace("Bearer access-", "");
    return codes[code] ? Response.json(codes[code]) : new Response("no", { status: 401 });
  }
  if (url.startsWith(`${api}/accounts/`)) {
    // Zoom's one-call account list is only for master accounts.
    return Response.json(
      { code: 200, message: "Only available for master account." },
      { status: 400 },
    );
  }
  if (url.startsWith(`${api}/users?`)) {
    const page = new URL(url).searchParams.get("next_page_token");
    return Response.json(
      page
        ? { users: [{ id: "zoom-user-somebody-else" }] }
        : { users: [{ id: "zoom-user-admin" }], next_page_token: "page-2" },
    );
  }
  if (url.startsWith(`${api}/users/zoom-user-somebody-else/recordings`)) {
    return Response.json({ meetings: accountRecordings });
  }
  if (url.startsWith(`${api}/users/zoom-user-admin/recordings`) && adminRecordingsRefused) {
    return Response.json({ code: 124, message: "Invalid access token." }, { status: 401 });
  }
  if (url.startsWith(`${api}/users/zoom-user-admin/recordings`)) {
    return Response.json({ meetings: [] });
  }
  if (url.startsWith(`${api}/users/me/recordings`)) return Response.json({ meetings: recordings });
  return null;
}

beforeEach(() => {
  process.env.ZOOM_CLIENT_ID = "zoom-client-id";
  process.env.ZOOM_CLIENT_SECRET = "zoom-client-secret";
  process.env.ZOOM_WEBHOOK_SECRET = SECRET;
  process.env.ZOOM_OAUTH_URL = "https://zoom.test";
  process.env.ZOOM_API_URL = "https://api.zoom.test/v2";
  process.env.CONVEX_SITE_URL = "https://site.test";
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  codes = {};
  refreshes = 0;
  refreshStatus = 200;
  revoked = [];
  toolkitCalls = [];
  recordings = [];
  accountRecordings = [];
  adminRecordingsRefused = false;
  tradedWith = {};
  issuedTo = {};
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "https://zoom.test/oauth/token") return tokenAnswer(init);
    if (url.startsWith("https://zoom.test/oauth/revoke?")) {
      revoked.push(new URL(url).searchParams.get("token") ?? "");
      return Response.json({});
    }
    if (url.startsWith("https://toolkit.example/")) {
      toolkitCalls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
      return Response.json({ code: 202, job_id: "toolkit-job-1" }, { status: 202 });
    }
    return apiAnswer(url, init) ?? new Response("unknown", { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const key of [
    "ZOOM_CLIENT_ID",
    "ZOOM_CLIENT_SECRET",
    "ZOOM_WEBHOOK_SECRET",
    "ZOOM_ACCOUNT_CLIENT_ID",
    "ZOOM_ACCOUNT_CLIENT_SECRET",
    "ZOOM_ACCOUNT_WEBHOOK_SECRET",
    "ZOOM_OAUTH_URL",
    "ZOOM_API_URL",
    "CONVEX_SITE_URL",
  ]) {
    delete process.env[key];
  }
});

export const JORDAN: ZoomUser = {
  id: "zoom-user-jordan",
  account_id: "zoom-account-1",
  email: "jordan@salthouse.test",
  display_name: "Jordan Lee",
};

export async function setUp({ toolkit = true } = {}) {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const member = await addPerson(t, "Maya Ortiz", [team], "member");
  if (toolkit) await connectToolkit(t, team, owner.id);
  return { t, team, owner, member };
}

type Backend = ReturnType<typeof backend>;
type Setup = Awaited<ReturnType<typeof setUp>>;
/** The two Zoom apps, as Better Auth providers, and the result each comes back with. */
export const APPS = {
  person: { provider: ZOOM, param: "zoom" },
  account: { provider: ZOOM_ACCOUNT, param: "zoomAccount" },
} as const;

/** Settings' Connect button for one Zoom app (the dashboard's start route). */
export async function beginZoom(t: Backend, person: { id: string }, wholeAccount = false) {
  const app = wholeAccount ? APPS.account : APPS.person;
  return await beginLink(t, person, { ...app, page: "/settings/integrations/zoom" });
}

/**
 * Plays Zoom sending the browser back to /zoom/callback, which passes it to the
 * dashboard's return route; that hands it to the provider its cookie names (`via`, the
 * app the member started with unless a test says otherwise). Gives the result Settings
 * is sent back with ("linked" or "refused").
 */
export async function zoomBack(
  t: Backend,
  begun: Begun,
  code: string,
  user: ZoomUser,
  via: keyof typeof APPS = "person",
) {
  codes[code] = user;
  const asked = new URL(begun.url).searchParams;
  issuedTo[code] = asked.get("client_id") === "zoom-account-client-id" ? "account" : "person";
  const state = asked.get("state");
  const bounced = await t.fetch(`/zoom/callback?code=${code}&state=${state}`, { method: "GET" });
  expect(bounced.status).toBe(302);
  const onward = new URL(bounced.headers.get("location") ?? "");
  expect(onward.origin + onward.pathname).toBe(`${DASHBOARD}/api/integrations/zoom/return`);
  const answer = await t.fetch(`/api/auth/callback/${APPS[via].provider}${onward.search}`, {
    method: "GET",
    headers: { cookie: begun.cookie },
  });
  expect(answer.status).toBe(302);
  const back = new URL(answer.headers.get("location") ?? "", DASHBOARD).searchParams;
  return back.get(APPS.person.param) ?? back.get(APPS.account.param);
}

/**
 * A member connects Zoom from Settings: links it, comes back, and Settings puts it on the
 * team. Gives the result Settings shows.
 */
export async function connect(
  setup: Setup,
  user = JORDAN,
  { person = setup.owner, wholeAccount = false, code = "c1", team = setup.team } = {},
) {
  const begun = await beginZoom(setup.t, person, wholeAccount);
  const back = await zoomBack(setup.t, begun, code, user, wholeAccount ? "account" : "person");
  if (back !== "linked") return back;
  return await person.as.action(api.integrations.zoom.attach, {
    organizationId: team,
    ...(wholeAccount ? { wholeAccount: true } : {}),
  });
}

/** Sends an event signed the way Zoom signs them. */
export async function sendEvent(
  t: ReturnType<typeof backend>,
  event: unknown,
  {
    secret = SECRET,
    timestamp = String(Math.floor(Date.now() / 1000)),
    path = "/zoom/events",
  } = {},
) {
  const body = JSON.stringify(event);
  const signature = `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex")}`;
  return await t.fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-zm-request-timestamp": timestamp,
      "x-zm-signature": signature,
    },
    body,
  });
}

export const FILES = [
  {
    id: "file-gallery",
    file_type: "MP4",
    file_extension: "MP4",
    file_size: 900,
    recording_type: "gallery_view",
    download_url: "https://zoom.test/rec/download/gallery",
    status: "completed",
  },
  {
    id: "file-screen",
    file_type: "MP4",
    file_extension: "MP4",
    file_size: 2_000_000,
    recording_type: "shared_screen_with_speaker_view",
    download_url: "https://zoom.test/rec/download/screen",
    status: "completed",
  },
  {
    id: "file-audio",
    file_type: "M4A",
    file_size: 100,
    recording_type: "audio_only",
    download_url: "https://zoom.test/rec/download/audio",
    status: "completed",
  },
];

export function completed(hostId = JORDAN.id, files: unknown[] = FILES) {
  return {
    event: "recording.completed",
    event_ts: Date.now(),
    download_token: "zoom-download-token",
    payload: {
      account_id: "zoom-account-1",
      object: {
        uuid: "meeting-uuid-1==",
        id: 123456789,
        host_id: hostId,
        topic: "Weekly Sync: Launch / Plan",
        start_time: "2026-11-18T17:00:00Z",
        duration: 42,
        recording_files: files,
      },
    },
  };
}

/** For tests in other files, which cannot reassign `refreshStatus` themselves. */
export function setRefreshStatus(value: number) {
  refreshStatus = value;
}

/** For tests in other files, which cannot reassign `recordings` themselves. */
export function setRecordings(value: typeof recordings) {
  recordings = value;
}

/** For tests in other files, which cannot reassign `accountRecordings` themselves. */
export function setAccountRecordings(value: typeof accountRecordings) {
  accountRecordings = value;
}

/** For tests in other files, which cannot reassign `adminRecordingsRefused` themselves. */
export function setAdminRecordingsRefused(value: typeof adminRecordingsRefused) {
  adminRecordingsRefused = value;
}
