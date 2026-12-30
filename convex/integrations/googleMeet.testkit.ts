// Shared setup for the googleMeet tests: the stand-ins for outside services and the
// steps most tests start with. Not a function module: the dotted name keeps it out of deploys.
import { afterEach, beforeEach, vi } from "vitest";
import { GOOGLE_MEET_SCOPES } from "../lib/googleMeet";
import { linkGoogle } from "../lib/googleLink.testkit";
import { expireLinked } from "../lib/linkAccount.testkit";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit } from "../test.toolkit";

// Google Meet recordings brought in by themselves: a member connects their Google account
// from Settings, the dashboard asks Meet every few minutes for recordings that finished
// saving to Drive, and the team's toolkit streams each file from Drive into the team's
// folder, where it becomes an upload like any other.

export const G = "https://google.test";

type GoogleUser = { sub: string; email: string; name: string };
export let codes: Record<string, GoogleUser> = {};
export let granted = GOOGLE_MEET_SCOPES.join(" ");
export let refreshes = 0;
/** How Google answers a renewal: 200 renews, 400 refuses the sign-in, 503 is down. */
let refreshAnswer = 200;
export let revoked: string[] = [];
export let toolkitCalls: { url: string; body: Record<string, unknown> }[] = [];
export let conferenceFilters: string[] = [];
export let conferences: { name: string; startTime: string; endTime?: string }[] = [];
export let recordings: Record<string, unknown[]> = {};
export let driveFiles: Record<string, Record<string, unknown>> = {};
export let driveLists: URLSearchParams[] = [];
// Any request to Google Calendar: there should never be one.
export let calendarAsks: string[] = [];
export const PICTURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);

export const refused = () => new Response("no", { status: 401 });

/** Google's token requests: a code for tokens, or the refresh token for a new access token. */
function tokenAnswer(form: URLSearchParams) {
  if (
    form.get("client_id") !== "google-client-id" ||
    form.get("client_secret") !== "google-client-secret"
  ) {
    return Response.json({ error: "invalid_client" }, { status: 401 });
  }
  if (form.get("grant_type") === "refresh_token") {
    if (refreshAnswer === 503) return new Response("down", { status: 503 });
    if (refreshAnswer !== 200 || form.get("refresh_token") !== "refresh-1") {
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    refreshes++;
    // Google keeps the same refresh token and sends none back.
    return Response.json({ access_token: `access-renewed-${refreshes}`, expires_in: 3599 });
  }
  const code = form.get("code") ?? "";
  if (!codes[code] || form.get("redirect_uri") !== "https://site.test/google-meet/callback") {
    return Response.json({ error: "invalid_grant" }, { status: 400 });
  }
  return Response.json({
    access_token: `access-${code}`,
    refresh_token: "refresh-1",
    expires_in: 3599,
    scope: granted,
  });
}

const isMine = (file: Record<string, unknown>) =>
  Boolean((file.owners as { me?: boolean }[] | undefined)?.some((owner) => owner.me));

/** Narrows to the person's own files, or to files others own, as the query asks. */
function ownedAsAsked(q: string, file: Record<string, unknown>) {
  if (q.includes("not 'me' in owners")) return !isMine(file);
  if (q.includes("'me' in owners")) return isMine(file);
  return true;
}

/** Drive lists the videos Meet made, newest first, a page at a time. */
function driveList(url: URL) {
  driveLists.push(url.searchParams);
  const size = Number(url.searchParams.get("pageSize"));
  const from = Number(url.searchParams.get("pageToken") ?? 0);
  const q = url.searchParams.get("q") ?? "";
  const after = /createdTime > '([^']+)'/.exec(q)?.[1];
  const all = Object.values(driveFiles)
    .filter((one) => String(one.mimeType).startsWith("video/") && !one.trashed)
    .filter((one) => ownedAsAsked(q, one))
    .filter((one) => !after || String(one.createdTime) > after)
    .sort((a, b) => String(b.createdTime).localeCompare(String(a.createdTime)));
  return Response.json({
    files: all.slice(from, from + size),
    ...(from + size < all.length ? { nextPageToken: String(from + size) } : {}),
  });
}

/** One Meet recording, by its name. */
function oneRecording(name: string) {
  const found = Object.values(recordings)
    .flat()
    .find((one) => (one as { name: string }).name === name);
  return found ? Response.json(found) : new Response("no", { status: 404 });
}

/** Meet, Drive and Calendar, once signed in: [pattern on the path, answer]. */
const SIGNED_IN: [RegExp, (url: URL, match: RegExpExecArray) => Response][] = [
  [
    /^\/v2\/conferenceRecords$/,
    (url) => {
      conferenceFilters.push(url.searchParams.get("filter") ?? "");
      return Response.json({ conferenceRecords: conferences });
    },
  ],
  [
    /^\/v2\/(conferenceRecords\/[^/]+)\/recordings$/,
    (_, match) => Response.json({ recordings: recordings[match[1]] ?? [] }),
  ],
  [/^\/v2\/(conferenceRecords\/[^/]+\/recordings\/[^/]+)$/, (_, match) => oneRecording(match[1])],
  [/^\/drive\/v3\/files$/, driveList],
  [
    /^\/drive\/v3\/files\/([^/]+)$/,
    (_, match) =>
      driveFiles[match[1]]
        ? Response.json(driveFiles[match[1]])
        : new Response("no", { status: 404 }),
  ],
  [
    /^\/calendar\//,
    (url) => {
      calendarAsks.push(url.pathname);
      return new Response("no", { status: 403 });
    },
  ],
  [/^\/thumb\/([^/]+)$/, () => new Response(PICTURE, { headers: { "content-type": "image/png" } })],
];

/** Google before signing in: tokens, signing out and who you are. */
function accountAnswer(url: URL, init: RequestInit | undefined, bearer: string) {
  if (url.href === `${G}/token`) return tokenAnswer(new URLSearchParams(String(init?.body ?? "")));
  if (url.href === `${G}/revoke`) {
    revoked.push(new URLSearchParams(String(init?.body ?? "")).get("token") ?? "");
    return Response.json({});
  }
  if (url.href === `${G}/v1/userinfo`) {
    const code = bearer.replace("access-", "");
    return codes[code] ? Response.json(codes[code]) : refused();
  }
  return null;
}

/** Google and the toolkit, as the backend reaches them. */
async function googleFetch(input: string | URL, init?: RequestInit) {
  const url = new URL(String(input));
  const bearer = String(new Headers(init?.headers).get("authorization")).replace("Bearer ", "");
  const account = accountAnswer(url, init, bearer);
  if (account) return account;
  if (!bearer.startsWith("access-") && url.origin === G) return refused();
  for (const [pattern, answer] of SIGNED_IN) {
    const match = pattern.exec(url.pathname);
    if (match) return answer(url, match);
  }
  if (url.href.startsWith("https://toolkit.example/")) {
    toolkitCalls.push({ url: url.href, body: JSON.parse(String(init?.body ?? "{}")) });
    return Response.json({ code: 202, job_id: "toolkit-job-1" }, { status: 202 });
  }
  return new Response("unknown", { status: 404 });
}

beforeEach(() => {
  // Work the backend schedules (the workpool, Google sign-out) waits for the test to run it,
  // so none of it logs after the file's environment is gone.
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  process.env.GOOGLE_MEET_CLIENT_ID = "google-client-id";
  process.env.GOOGLE_MEET_CLIENT_SECRET = "google-client-secret";
  process.env.GOOGLE_MEET_STAND_IN_URL = G;
  process.env.CONVEX_SITE_URL = "https://site.test";
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  codes = {};
  granted = GOOGLE_MEET_SCOPES.join(" ");
  refreshes = 0;
  refreshAnswer = 200;
  revoked = [];
  toolkitCalls = [];
  conferenceFilters = [];
  conferences = [];
  recordings = {};
  driveFiles = {};
  driveLists = [];
  calendarAsks = [];
  vi.stubGlobal("fetch", googleFetch);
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

export const JORDAN: GoogleUser = {
  sub: "google-user-jordan",
  email: "jordan@salthouse.test",
  name: "Jordan Lee",
};

export async function setUp({ toolkit = true } = {}) {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const member = await addPerson(t, "Maya Ortiz", [team], "member");
  if (toolkit) await connectToolkit(t, team, owner.id);
  return { t, team, owner, member };
}

/** Connects Google Meet from Settings: Google answers with `code` for `user`. */
export async function connect(
  setup: Awaited<ReturnType<typeof setUp>>,
  user = JORDAN,
  { person = setup.owner, team = setup.team, code = "c1" } = {},
) {
  codes[code] = user;
  return await linkGoogle(setup.t, { person, team, service: "meet", code });
}

/** Makes the linked Google account's access token run out `at` (now when not given). */
export const expireGoogle = (setup: Awaited<ReturnType<typeof setUp>>, at?: number) =>
  expireLinked(setup.t, "google-workspace", at);

export const HOUR = 60 * 60 * 1000;

/** A meeting that ended a while ago, with one recording Meet has finished saving. */
export function meetingEnded({
  id = "conf-1",
  file = "1kuceFZohVoCh6FulBHxwy6I15Ogpc4hP",
  title = "Weekly Sync: Launch / Plan",
  endedAgo = HOUR,
  state = "FILE_GENERATED",
} = {}) {
  const end = Date.now() - endedAgo;
  const start = end - 42 * 60 * 1000;
  conferences.push({
    name: `conferenceRecords/${id}`,
    startTime: new Date(start).toISOString(),
    endTime: new Date(end).toISOString(),
  });
  recordings[`conferenceRecords/${id}`] = [
    {
      name: `conferenceRecords/${id}/recordings/rec-${id}`,
      state,
      startTime: new Date(start).toISOString(),
      endTime: new Date(end).toISOString(),
      driveDestination: { file, exportUri: `https://drive.google.com/file/d/${file}/view` },
    },
  ];
  // Meet puts the file in the organizer's Drive only once it has finished saving it.
  if (state !== "FILE_GENERATED")
    return { start, recordingName: `conferenceRecords/${id}/recordings/rec-${id}`, file };
  driveFiles[file] = {
    id: file,
    owners: [{ displayName: "Owner", me: true }],
    name: `${title} (2026-11-18 10:02 GMT-8) - Recording`,
    size: "2000000",
    mimeType: "video/mp4",
    createdTime: new Date(end).toISOString(),
    videoMediaMetadata: { durationMillis: String(42 * 60 * 1000) },
  };
  return { start, recordingName: `conferenceRecords/${id}/recordings/rec-${id}`, file };
}

export async function connectionOf(setup: Awaited<ReturnType<typeof setUp>>) {
  const [row] = await setup.t.run((ctx) => ctx.db.query("googleMeetConnections").collect());
  return row;
}

/** Connected a day ago, so meetings that ended in the last hours are new to the check. */
export async function connectedEarlier(setup: Awaited<ReturnType<typeof setUp>>) {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  await connect(setup);
  const row = await connectionOf(setup);
  await setup.t.run((ctx) => ctx.db.patch(row._id, { watchFrom: Date.now() - 24 * HOUR }));
  return await connectionOf(setup);
}

/** A Meet recording that sits in Drive only: Meet itself forgot the meeting long ago. */
export function oldRecordingInDrive(id: string, daysAgo: number, size = 3_000_000 + daysAgo) {
  const saved = Date.now() - daysAgo * 24 * HOUR;
  driveFiles[id] = {
    id,
    name: `Client Call ${daysAgo} - 2025/03/04 09:15 PST - Recording.mp4`,
    size: String(size),
    mimeType: "video/mp4",
    createdTime: new Date(saved).toISOString(),
    videoMediaMetadata: { durationMillis: String(30 * 60 * 1000) },
  };
  return { saved, size };
}

/** A Meet recording someone else organized, in their Drive, shared with the person. */
export function sharedWithMe(id: string, savedAgo: number, by = "Andrew Fink") {
  driveFiles[id] = {
    id,
    name: "Tylan / Andrew - 2025/04/23 14:59 CDT - Recording",
    size: String(4_000_000 + savedAgo / 1000),
    mimeType: "video/mp4",
    createdTime: new Date(Date.now() - savedAgo).toISOString(),
    videoMediaMetadata: { durationMillis: String(21 * 60 * 1000) },
    owners: [{ displayName: by, emailAddress: "andrew@example.test", me: false }],
  };
}

/** A recording of a call with no title: Meet names its file after the meeting code. */
export function codeNamedInDrive(id: string, code: string, daysAgo: number) {
  const saved = Date.now() - daysAgo * 24 * HOUR;
  driveFiles[id] = {
    id,
    name: `${code} (2026-10-28 12:40 GMT-7) - Recording`,
    size: String(5_000_000 + daysAgo),
    mimeType: "video/mp4",
    createdTime: new Date(saved).toISOString(),
    videoMediaMetadata: { durationMillis: String(40 * 60 * 1000) },
  };
  return saved - 40 * 60 * 1000;
}

/** For tests in other files, which cannot reassign `granted` themselves. */
export function setGranted(value: typeof granted) {
  granted = value;
}

/** For tests in other files, which cannot reassign `refreshAnswer` themselves. */
export function setRefreshAnswer(value: typeof refreshAnswer) {
  refreshAnswer = value;
}
