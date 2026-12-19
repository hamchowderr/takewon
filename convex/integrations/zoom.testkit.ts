// Shared setup for the zoom tests: the stand-ins for outside services and the
// steps most tests start with. Not a function module: the dotted name keeps it out of deploys.
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { api } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit } from "../test.toolkit";

// Zoom meetings brought in by themselves: a member connects their Zoom from Settings,
// Zoom says when a cloud recording is finished, and the team's toolkit streams the file
// from Zoom into the team's folder, where it becomes an upload like any other.

export const SECRET = "zoom-webhook-secret-token";

export type ZoomUser = { id: string; account_id: string; email: string; display_name: string };
export let codes: Record<string, ZoomUser> = {};
export let refreshes = 0;
export let toolkitCalls: { url: string; body: Record<string, unknown> }[] = [];
export let recordings: unknown[] = [];
let accountRecordings: unknown[] = [];
let adminRecordingsRefused = false;
// Which app's keys each sign-in code was traded with.
export let tradedWith: Record<string, string> = {};
export const ACCOUNT_SECRET = "zoom-account-webhook-secret-token";
const PERSON_AUTH = `Basic ${btoa("zoom-client-id:zoom-client-secret")}`;
const ACCOUNT_AUTH = `Basic ${btoa("zoom-account-client-id:zoom-account-client-secret")}`;

/** Zoom's token endpoint: a code from `codes` traded once, or refresh-1 refreshed. */
function tokenAnswer(init?: RequestInit): Response {
  const auth = new Headers(init?.headers).get("authorization");
  if (auth !== PERSON_AUTH && auth !== ACCOUNT_AUTH) return new Response("no", { status: 401 });
  const form = new URLSearchParams(String(init?.body ?? ""));
  tradedWith[form.get("code") ?? form.get("refresh_token") ?? ""] =
    auth === ACCOUNT_AUTH ? "account" : "person";
  if (form.get("grant_type") === "refresh_token") {
    if (form.get("refresh_token") !== "refresh-1") return new Response("no", { status: 400 });
    refreshes++;
    return Response.json({
      access_token: "access-2",
      refresh_token: "refresh-2",
      expires_in: 3600,
    });
  }
  if (
    !codes[form.get("code") ?? ""] ||
    form.get("redirect_uri") !== "https://site.test/zoom/callback"
  ) {
    return Response.json({ error: "invalid_grant" }, { status: 400 });
  }
  return Response.json({
    access_token: `access-${form.get("code")}`,
    refresh_token: "refresh-1",
    expires_in: 3600,
  });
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
  toolkitCalls = [];
  recordings = [];
  accountRecordings = [];
  adminRecordingsRefused = false;
  tradedWith = {};
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "https://zoom.test/oauth/token") return tokenAnswer(init);
    if (url === "https://zoom.test/oauth/revoke?token=refresh-1") return Response.json({});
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

/** Plays Zoom: the person signs in, and Zoom sends them back with a code. */
export async function comeBack(
  t: ReturnType<typeof backend>,
  startUrl: string,
  code: string,
  user: ZoomUser,
) {
  codes[code] = user;
  const state = new URL(startUrl).searchParams.get("state");
  const back = await t.fetch(`/zoom/callback?code=${code}&state=${state}`, { method: "GET" });
  expect(back.status).toBe(302);
  return new URL(back.headers.get("location") ?? "").searchParams.get("zoom");
}

export async function connect(setup: Awaited<ReturnType<typeof setUp>>, user = JORDAN) {
  const url = await setup.owner.as.mutation(api.integrations.zoom.startLink, {
    organizationId: setup.team,
  });
  return await comeBack(setup.t, url, "c1", user);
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
