// Shared setup for the microsoft tests: the stand-ins for outside services and the
// steps most tests start with. Not a function module: the dotted name keeps it out of deploys.
import { afterEach, beforeEach, vi } from "vitest";
import { expireLinked } from "../lib/linkAccount.testkit";
import { lastAsked, linkMicrosoft, type MicrosoftService } from "../lib/microsoftLink.testkit";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit } from "../test.toolkit";

// Teams meetings brought in by themselves: a member connects their Microsoft 365 account
// from Settings, the dashboard watches their OneDrive, and when Teams saves a recording
// to the Recordings folder the team's toolkit streams it into the team's folder, where
// it becomes an upload like any other.

export const LOGIN = "https://login.test/common";
export const GRAPH = "https://graph.test/v1.0";

type MsUser = {
  id: string;
  displayName: string;
  mail: string | null;
  userPrincipalName: string;
};
export let codes: Record<string, MsUser> = {};
export let refreshes = 0;
// How Microsoft answers a renewal: renewed, refused (400), refused until the member signs
// in again (interaction_required) or down for a while (503).
let refreshAnswer: 200 | 400 | "interaction_required" | 503 = 200;
// The scopes the account was granted so far: Microsoft sends them all back with tokens.
let granted = new Set<string>();
export let toolkitCalls: { url: string; body: Record<string, unknown> }[] = [];
export let subscriptions: { method: string; url: string; body: Record<string, unknown> }[] = [];
export let files: Record<string, unknown>[] = [];
let hasFolder = true;
// Files in other people's OneDrives shared with the signed-in account, and the scopes
// each token request asked for.
export let sharedFiles: { driveId: string; item: Record<string, unknown> }[] = [];
export let tokenScopes: string[] = [];
// Recordings Teams saved in a channel's files (SharePoint), and whether that channel has
// a Recordings folder yet.
let channelFiles: Record<string, unknown>[] = [];
let channelHasRecordings = true;

export const notFound = () => Response.json({ error: { code: "itemNotFound" } }, { status: 404 });

/** A Graph item with the address it can be downloaded from; not found when missing. */
const downloadable = (item: Record<string, unknown> | undefined, link: string) =>
  item ? Response.json({ ...item, "@microsoft.graph.downloadUrl": link }) : notFound();

/** Microsoft's token requests: a code for tokens, or the refresh token for new ones. */
function tokenAnswer(form: URLSearchParams) {
  tokenScopes.push(form.get("scope") ?? "");
  if (
    form.get("client_id") !== "ms-client-id" ||
    form.get("client_secret") !== "ms-client-secret"
  ) {
    return new Response("no", { status: 401 });
  }
  if (form.get("grant_type") === "refresh_token") {
    if (refreshAnswer === 503) return new Response("down", { status: 503 });
    if (refreshAnswer === "interaction_required") {
      return Response.json({ error: "interaction_required" }, { status: 400 });
    }
    if (refreshAnswer === 400 || form.get("refresh_token") !== "refresh-1") {
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    refreshes++;
    return Response.json({
      access_token: "access-2",
      refresh_token: "refresh-1",
      expires_in: 3600,
      scope: [...granted].join(" "),
    });
  }
  const code = form.get("code") ?? "";
  if (!codes[code] || form.get("redirect_uri") !== "https://site.test/microsoft/callback") {
    return Response.json({ error: "invalid_grant" }, { status: 400 });
  }
  for (const one of lastAsked()) granted.add(one);
  return Response.json({
    access_token: `access-${code}`,
    refresh_token: "refresh-1",
    expires_in: 3600,
    scope: [...granted].join(" "),
  });
}

/** Microsoft's search finds the member's own files and files shared with them. */
const searchAnswer = () =>
  Response.json({
    value: [
      { id: "own-hit", name: "Mine-20261118_170302-Meeting Recording.mp4" },
      ...sharedFiles.map(({ driveId, item }) => ({
        id: `hit-${item.id}`,
        name: item.name,
        remoteItem: { id: item.id, parentReference: { driveId } },
      })),
    ],
  });

const CHANNEL_ITEMS = `${GRAPH}/drives/drive-video/items/`;
const MY_ITEMS = `${GRAPH}/me/drive/items/`;

/** A recording in a channel's files. */
function channelItem(url: string) {
  const id = decodeURIComponent(url.slice(CHANNEL_ITEMS.length).split("?")[0]);
  const found = channelFiles.find((file) => file.id === id);
  return downloadable(found, `https://sharepoint.test/dl/${id}?t=channel`);
}

/** A file in someone else's OneDrive shared with the account. */
function sharedItem(url: string) {
  const [driveId, , itemId] = url
    .slice(`${GRAPH}/drives/`.length)
    .split("?")[0]
    .split("/")
    .map(decodeURIComponent);
  const found = sharedFiles.find((one) => one.driveId === driveId && one.item.id === itemId);
  return downloadable(found?.item, `https://onedrive.test/dl/${itemId}?t=shared`);
}

/** Watches on the OneDrive: made, renewed and stopped. */
function subscriptionAnswer(url: string, init: RequestInit | undefined) {
  const method = init?.method ?? "GET";
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  subscriptions.push({ method, url, body });
  if (method === "POST") {
    return Response.json(
      { id: "sub-1", expirationDateTime: body.expirationDateTime },
      { status: 201 },
    );
  }
  return method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({ id: "sub-1" });
}

type GraphAnswer = (url: string, init: RequestInit | undefined, bearer: string) => Response;

/** The Graph requests the backend makes, tried in order: [matches(url), answer]. */
const GRAPH_ROUTES: [(url: string) => boolean, GraphAnswer][] = [
  [
    (url) => url === `${GRAPH}/me`,
    (_, __, bearer) => {
      const user = codes[bearer.replace("access-", "")] ?? Object.values(codes)[0];
      return user ? Response.json(user) : new Response("no", { status: 401 });
    },
  ],
  [
    (url) => url === `${GRAPH}/me/drive/special/recordings`,
    () =>
      hasFolder
        ? Response.json({ id: "folder-rec", name: "Recordings", folder: { childCount: 1 } })
        : notFound(),
  ],
  [(url) => url === `${GRAPH}/me/drive/root:/Recordings`, notFound],
  [(url) => url.startsWith(`${GRAPH}/me/drive/search(q='Recording')`), searchAnswer],
  [
    (url) => url.startsWith(`${GRAPH}/me/joinedTeams`),
    () => Response.json({ value: [{ id: "team-video", displayName: "Video team" }] }),
  ],
  [
    (url) => url.startsWith(`${GRAPH}/teams/team-video/channels?`),
    () =>
      Response.json({
        value: [
          { id: "19:general", displayName: "General" },
          { id: "19:edits", displayName: "Edits" },
        ],
      }),
  ],
  [
    (url) =>
      url === `${GRAPH}/teams/team-video/channels/${encodeURIComponent("19:edits")}/filesFolder`,
    () =>
      Response.json({
        id: "folder-edits",
        name: "Edits",
        folder: {},
        parentReference: { driveId: "drive-video" },
      }),
  ],
  [
    (url) => url.startsWith(`${CHANNEL_ITEMS}folder-edits:/Recordings:/children`),
    () => (channelHasRecordings ? Response.json({ value: channelFiles }) : notFound()),
  ],
  [(url) => url.startsWith(CHANNEL_ITEMS), channelItem],
  [(url) => url.startsWith(`${GRAPH}/drives/`), sharedItem],
  [
    (url) => url.startsWith(`${MY_ITEMS}folder-rec/children`),
    () => Response.json({ value: files }),
  ],
  [
    (url) => url.startsWith(MY_ITEMS),
    (url) => {
      const id = decodeURIComponent(url.slice(MY_ITEMS.length));
      const found = files.find((file) => file.id === id);
      return downloadable(found, `https://onedrive.test/dl/${id}?t=fresh`);
    },
  ],
  [(url) => url.startsWith(`${GRAPH}/subscriptions`), subscriptionAnswer],
];

/** Microsoft sign-in, Graph and the toolkit, as the backend reaches them. */
async function microsoftFetch(input: string | URL, init?: RequestInit) {
  const url = String(input);
  if (url === `${LOGIN}/oauth2/v2.0/token`) {
    return tokenAnswer(new URLSearchParams(String(init?.body ?? "")));
  }
  if (url.startsWith(GRAPH)) {
    const bearer = String(new Headers(init?.headers).get("authorization")).replace("Bearer ", "");
    if (!bearer.startsWith("access-")) return new Response("no", { status: 401 });
    const route = GRAPH_ROUTES.find(([matches]) => matches(url));
    return route ? route[1](url, init, bearer) : new Response("unknown", { status: 404 });
  }
  if (url.startsWith("https://toolkit.example/")) {
    toolkitCalls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
    return Response.json({ code: 202, job_id: "toolkit-job-1" }, { status: 202 });
  }
  return new Response("unknown", { status: 404 });
}

beforeEach(() => {
  process.env.MICROSOFT_CLIENT_ID = "ms-client-id";
  process.env.MICROSOFT_CLIENT_SECRET = "ms-client-secret";
  process.env.MICROSOFT_LOGIN_URL = LOGIN;
  process.env.MICROSOFT_GRAPH_URL = GRAPH;
  process.env.CONVEX_SITE_URL = "https://site.test";
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  codes = {};
  refreshes = 0;
  refreshAnswer = 200;
  granted = new Set();
  toolkitCalls = [];
  subscriptions = [];
  files = [];
  hasFolder = true;
  sharedFiles = [];
  tokenScopes = [];
  channelFiles = [];
  channelHasRecordings = true;
  vi.stubGlobal("fetch", microsoftFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const key of [
    "MICROSOFT_CLIENT_ID",
    "MICROSOFT_CLIENT_SECRET",
    "MICROSOFT_LOGIN_URL",
    "MICROSOFT_GRAPH_URL",
    "CONVEX_SITE_URL",
  ]) {
    delete process.env[key];
  }
});

export const JORDAN: MsUser = {
  id: "ms-user-jordan",
  displayName: "Jordan Lee",
  mail: "jordan@salthouse.test",
  userPrincipalName: "jordan@salthouse.onmicrosoft.test",
};

/** A recording Teams saved, the way OneDrive lists it. */
export function recording(
  id = "item-1",
  name = "Weekly Sync-20261118_170302-Meeting Recording.mp4",
  minutesAgo = 1,
) {
  return {
    id,
    name,
    size: 2_000_000,
    createdDateTime: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
    lastModifiedDateTime: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
    file: { mimeType: "video/mp4" },
    video: { duration: 42 * 60_000 },
  };
}

export async function setUp({ toolkit = true } = {}) {
  // Scheduled work waits until a test runs it, so each test says when.
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const member = await addPerson(t, "Maya Ortiz", [team], "member");
  if (toolkit) await connectToolkit(t, team, owner.id);
  return { t, team, owner, member };
}

/** Connects Microsoft 365 recordings from Settings: Microsoft answers with `code` for `user`. */
export async function connect(
  setup: Awaited<ReturnType<typeof setUp>>,
  user = JORDAN,
  {
    person = setup.owner,
    team = setup.team,
    code = "c1",
    service = "microsoft" as MicrosoftService,
    scopes = undefined as string[] | undefined,
  } = {},
) {
  codes[code] = user;
  return await linkMicrosoft(setup.t, { person, team, service, code, scopes });
}

/** Makes the linked Microsoft account's access token run out `at` (now when not given). */
export const expireMicrosoft = (setup: Awaited<ReturnType<typeof setUp>>, at?: number) =>
  expireLinked(setup.t, "microsoft", at);

export async function runScheduled(t: ReturnType<typeof backend>) {
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

export const uploads = (t: ReturnType<typeof backend>) =>
  t.run((ctx) => ctx.db.query("uploads").collect());
export const jobs = (t: ReturnType<typeof backend>) =>
  t.run((ctx) => ctx.db.query("jobs").collect());

/** For tests in other files, which cannot reassign `refreshAnswer` themselves. */
export function setRefreshAnswer(value: typeof refreshAnswer) {
  refreshAnswer = value;
}

/** For tests in other files, which cannot reassign `files` themselves. */
export function setFiles(value: typeof files) {
  files = value;
}

/** For tests in other files, which cannot reassign `hasFolder` themselves. */
export function setHasFolder(value: typeof hasFolder) {
  hasFolder = value;
}

/** For tests in other files, which cannot reassign `sharedFiles` themselves. */
export function setSharedFiles(value: typeof sharedFiles) {
  sharedFiles = value;
}

/** For tests in other files, which cannot reassign `channelFiles` themselves. */
export function setChannelFiles(value: typeof channelFiles) {
  channelFiles = value;
}

/** For tests in other files, which cannot reassign `channelHasRecordings` themselves. */
export function setChannelHasRecordings(value: typeof channelHasRecordings) {
  channelHasRecordings = value;
}
