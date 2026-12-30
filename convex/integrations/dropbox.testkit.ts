// Shared setup for the dropbox tests: the stand-ins for outside services and the
// steps most tests start with. Not a function module: the dotted name keeps it out of deploys.
import { makeSignature } from "better-auth/crypto";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { api, components } from "../_generated/api";
import { type DropboxEntry, signatureOf } from "../lib/dropbox";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit, fakeToolkitStorage } from "../test.toolkit";

// Dropbox both ways: a member connects their Dropbox from Settings and picks folders to
// watch; new videos, sounds and pictures in them come into Uploads through the toolkit.
// An automation switched to send to Dropbox sends each finished run's files there.

// Better Auth reaches Dropbox at its real addresses; nothing leaves the test (fetch is stubbed).
export const AUTH = "https://www.dropbox.com";
const API = "https://api.dropboxapi.com";
const CONTENT = "https://content.dropbox.test";
export const SECRET = "dropbox-app-secret";

export type Account = {
  account_id: string;
  email: string;
  name: { display_name: string };
  root_info: { root_namespace_id: string; home_namespace_id: string };
};

export let codes: Record<string, Account> = {};
/** How Dropbox answers a renewal: false renews, a number is the error status it answers. */
/** How renewals are answered: normally, with a status, with an OAuth error, or never. */
let refuseRefresh: false | number | { status: number; error: string } | "hang" = false;
export let tokenForms: URLSearchParams[] = [];
// Every file and folder in the Dropbox, by path.
export let tree: DropboxEntry[] = [];
// Changes Dropbox has not told about yet, handed out once by list_folder/continue.
export let pending: DropboxEntry[] = [];
export let gone = new Set<string>();
export let toolkitCalls: { url: string; body: Record<string, unknown> }[] = [];
export let rpcCalls: { path: string; body: unknown; root: string | null }[] = [];
export let contentCalls: {
  path: string;
  arg: Record<string, unknown>;
  bytes: number;
  root: string | null;
}[] = [];
// Bytes of files in the bucket, by key, for reading them back in pieces.
export let bucketSizes: Record<string, number> = {};
export let toolkit: ReturnType<typeof fakeToolkitStorage>;

export const JORDAN: Account = {
  account_id: "dbid:jordan",
  email: "jordan@salthouse.test",
  name: { display_name: "Jordan Lee" },
  root_info: { root_namespace_id: "100", home_namespace_id: "100" },
};
export const MAYA_TEAM: Account = {
  account_id: "dbid:maya",
  email: "maya@salthouse.test",
  name: { display_name: "Maya Ortiz" },
  // A Dropbox team account: the team space's top is not the member's own folder.
  root_info: { root_namespace_id: "900", home_namespace_id: "901" },
};

export function file(path: string, size = 2_000_000, hash = `hash-${path}`): DropboxEntry {
  const name = path.split("/").pop()!;
  return {
    ".tag": "file",
    id: `id:${path}`,
    name,
    path_lower: path.toLowerCase(),
    path_display: path,
    server_modified: new Date().toISOString(),
    size,
    content_hash: hash,
    is_downloadable: true,
  };
}

export function folder(path: string, shared = false): DropboxEntry & { sharing_info?: unknown } {
  return {
    ".tag": "folder",
    id: `id:${path}`,
    name: path.split("/").pop()!,
    path_lower: path.toLowerCase(),
    path_display: path,
    ...(shared ? { sharing_info: { read_only: false } } : {}),
  };
}

export function under(path: string, entry: DropboxEntry) {
  const p = path.toLowerCase();
  return p === "" || (entry.path_lower ?? "").startsWith(`${p}/`);
}

type Rpc = { path: string; body: { path: string; recursive?: boolean; cursor?: string } };

const noSuchPath = (summary = "path/not_found/..") =>
  Response.json({ error_summary: summary }, { status: 409 });

/** True when `entry` sits straight inside the folder `at` (not deeper). */
const straightInside = (at: string, entry: DropboxEntry) =>
  !(entry.path_lower ?? "").slice(at.length + 1).includes("/");

/** Dropbox's token requests: a code for tokens, or a refresh token for a new access token. */
function tokenAnswer(form: URLSearchParams) {
  tokenForms.push(form);
  if (form.get("client_id") !== "dropbox-app-key" || form.get("client_secret") !== SECRET) {
    return new Response("no", { status: 401 });
  }
  if (form.get("grant_type") === "refresh_token") {
    if (refuseRefresh === "hang") return new Promise<Response>(() => {});
    if (refuseRefresh === 503) return new Response("Service Unavailable", { status: 503 });
    if (typeof refuseRefresh === "object") {
      return Response.json({ error: refuseRefresh.error }, { status: refuseRefresh.status });
    }
    if (refuseRefresh) return Response.json({ error: "invalid_grant" }, { status: refuseRefresh });
    // Dropbox keeps the same refresh token and sends only a new access token.
    return Response.json({ access_token: "access-renewed", expires_in: 14_400 });
  }
  const code = form.get("code") ?? "";
  if (!codes[code] || form.get("redirect_uri") !== "https://site.test/dropbox/callback") {
    return Response.json({ error: "invalid_grant" }, { status: 400 });
  }
  return Response.json({
    access_token: `access-${code}`,
    refresh_token: `refresh-${code}`,
    expires_in: 14_400,
    account_id: codes[code].account_id,
  });
}

/** Handing out the changes made under a watch cursor since it was last read. */
function changesSince(cursor: string) {
  if (cursor === "watch:/stale") return noSuchPath("reset/...");
  const flat = cursor.startsWith("watchflat:");
  const at = cursor.replace(/^watch(flat)?:/, "").replace(/#\d+$/, "");
  const mine = pending.filter((one) => under(at, one) && (!flat || straightInside(at, one)));
  pending = pending.filter((one) => !mine.includes(one));
  return Response.json({
    entries: mine,
    cursor: `watch${flat ? "flat" : ""}:${at}#1`,
    has_more: false,
  });
}

/** Dropbox's RPC calls, by name after /2/. */
const RPC: Record<string, (body: Rpc["body"], bearer: string) => Response> = {
  "users/get_current_account": (_, bearer) => {
    const account = codes[bearer.replace("access-", "")] ?? Object.values(codes)[0];
    return account ? Response.json(account) : new Response("no", { status: 401 });
  },
  "auth/token/revoke": () => Response.json(null),
  "files/get_metadata": (body) => {
    const found = tree.find((one) => one.path_lower === String(body.path).toLowerCase());
    return found ? Response.json(found) : noSuchPath();
  },
  "files/list_folder": (body) => {
    const entries = tree.filter(
      (one) => under(body.path, one) && (body.recursive || straightInside(body.path, one)),
    );
    return Response.json({ entries, cursor: `list:${body.path}`, has_more: false });
  },
  "files/list_folder/get_latest_cursor": (body) => {
    // A cursor from now on: changes made before it are not handed out.
    pending = pending.filter((one) => !under(body.path, one));
    // A folder watched on its own (not the folders inside it) gets a "flat" cursor.
    return Response.json({ cursor: `watch${body.recursive ? "" : "flat"}:${body.path}` });
  },
  "files/list_folder/continue": (body) => changesSince(String(body.cursor)),
  "files/get_temporary_link": (body) =>
    gone.has(body.path)
      ? noSuchPath("path/not_found/")
      : Response.json({ link: `https://dl.dropbox.test/${encodeURIComponent(body.path)}` }),
};

/** One RPC call, signed in with an access token. */
function rpcAnswer(url: string, init: RequestInit | undefined, headers: Headers) {
  const bearer = String(headers.get("authorization")).replace("Bearer ", "");
  if (!bearer.startsWith("access-")) return new Response("no", { status: 401 });
  const path = url.slice(`${API}/2/`.length);
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  rpcCalls.push({ path, body, root: headers.get("dropbox-api-path-root") });
  return Object.hasOwn(RPC, path)
    ? RPC[path](body, bearer)
    : new Response("unknown", { status: 404 });
}

/** Sending a file in, in one go or as an upload session. */
function contentAnswer(url: string, init: RequestInit | undefined, headers: Headers) {
  const path = url.slice(`${CONTENT}/2/`.length);
  const arg = JSON.parse(headers.get("dropbox-api-arg") ?? "{}");
  const bytes = (init?.body as ArrayBuffer | undefined)?.byteLength ?? 0;
  contentCalls.push({ path, arg, bytes, root: headers.get("dropbox-api-path-root") });
  if (path === "files/upload_session/start") return Response.json({ session_id: "session-1" });
  if (path === "files/upload_session/append_v2") return Response.json(null);
  const commit = (path === "files/upload" ? arg : arg.commit) as { path: string };
  return Response.json({ ".tag": "file", path_display: commit.path });
}

/** The team's bucket, read with a signed link, in pieces. */
function bucketAnswer(url: string, headers: Headers) {
  const key = decodeURIComponent(new URL(url).pathname.split("/").slice(2).join("/"));
  const size = bucketSizes[key];
  if (size === undefined) return new Response("no", { status: 404 });
  const range = /bytes=(\d+)-(\d+)/.exec(headers.get("range") ?? "");
  const start = range ? Number(range[1]) : 0;
  const end = range ? Math.min(Number(range[2]), size - 1) : size - 1;
  return new Response(new Uint8Array(end - start + 1), {
    status: range ? 206 : 200,
    headers: { "content-range": `bytes ${start}-${end}/${size}` },
  });
}

/** Dropbox, the team's bucket and the toolkit, as the backend reaches them. */
async function dropboxFetch(input: string | URL, init?: RequestInit) {
  const url = String(input);
  const headers = new Headers(init?.headers);
  if (url === `${API}/oauth2/token`) {
    return tokenAnswer(new URLSearchParams(String(init?.body ?? "")));
  }
  if (url.startsWith(`${API}/2/`)) return rpcAnswer(url, init, headers);
  if (url.startsWith(`${CONTENT}/2/`)) return contentAnswer(url, init, headers);
  if (url.startsWith("https://r2.example/")) return bucketAnswer(url, headers);
  if (url.startsWith("https://toolkit.example/")) {
    toolkitCalls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
    return Response.json({ code: 202, job_id: "toolkit-job-1" }, { status: 202 });
  }
  return new Response("unknown", { status: 404 });
}

beforeEach(() => {
  process.env.DROPBOX_APP_KEY = "dropbox-app-key";
  process.env.DROPBOX_APP_SECRET = SECRET;
  process.env.DROPBOX_API_URL = API;
  process.env.DROPBOX_CONTENT_URL = CONTENT;
  process.env.CONVEX_SITE_URL = "https://site.test";
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  codes = {};
  refuseRefresh = false;
  tokenForms = [];
  tree = [folder("/Raw footage"), folder("/Raw footage/Day 1"), folder("/Marketing", true)];
  pending = [];
  gone = new Set();
  toolkitCalls = [];
  rpcCalls = [];
  contentCalls = [];
  bucketSizes = {};
  vi.stubGlobal("fetch", dropboxFetch);
  // Storage requests go to an in-memory bucket; everything else to the stand-in above.
  toolkit = fakeToolkitStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const key of [
    "DROPBOX_APP_KEY",
    "DROPBOX_APP_SECRET",
    "DROPBOX_API_URL",
    "DROPBOX_CONTENT_URL",
    "CONVEX_SITE_URL",
  ]) {
    delete process.env[key];
  }
});

export async function setUp({ withToolkit = true } = {}) {
  // Scheduled work waits until a test runs it, so each test says when.
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const member = await addPerson(t, "Maya Ortiz", [team], "member");
  if (withToolkit) await connectToolkit(t, team, owner.id);
  return { t, team, owner, member };
}
export type SetUp = Awaited<ReturnType<typeof setUp>>;
export type Person = SetUp["owner"];

const DASHBOARD = "http://localhost:3000";

/** The signed session cookie the person's browser sends (addPerson's session). */
export async function sessionCookie(person: Person) {
  const token = `token-${person.id}`;
  const signature = await makeSignature(token, process.env.BETTER_AUTH_SECRET!);
  return `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
}

/** The cookies a response sets, as a Cookie header adds them. */
function cookiesSet(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .map((one) => one.split(";")[0])
    .filter((pair) => !pair.endsWith("="));
}

export type Started = { url: string; cookie: string; person: Person; team: string };

/** Settings' Connect button: Better Auth links a Dropbox to the person's account. */
export async function startLink(setup: SetUp, person: Person, team = setup.team) {
  const session = await sessionCookie(person);
  const response = await setup.t.fetch("/api/auth/link-social", {
    method: "POST",
    headers: { cookie: session, "content-type": "application/json", origin: DASHBOARD },
    body: JSON.stringify({
      provider: "dropbox",
      callbackURL: "/settings/integrations/dropbox?dropbox=linked",
      errorCallbackURL: "/settings/integrations/dropbox?dropbox=refused",
      disableRedirect: true,
    }),
  });
  expect(response.status).toBe(200);
  const { url } = (await response.json()) as { url: string };
  const cookie = [session, ...cookiesSet(response)].join("; ");
  return { url, cookie, person, team } satisfies Started;
}

/**
 * Dropbox sends the browser back to the registered address, which hands it to Better Auth
 * on the dashboard; Settings then puts the linked Dropbox on the team. Gives the result
 * Settings shows.
 */
export async function comeBack(t: SetUp["t"], started: Started, code: string, account: Account) {
  codes[code] = account;
  const state = new URL(started.url).searchParams.get("state");
  const bounced = await t.fetch(`/dropbox/callback?code=${code}&state=${state}`, {
    method: "GET",
  });
  expect(bounced.status).toBe(302);
  const onward = new URL(bounced.headers.get("location") ?? "");
  expect(onward.origin + onward.pathname).toBe(`${DASHBOARD}/api/auth/callback/dropbox`);
  const back = await t.fetch(onward.pathname + onward.search, {
    method: "GET",
    headers: { cookie: started.cookie },
  });
  expect(back.status).toBe(302);
  const result = new URL(back.headers.get("location") ?? "", DASHBOARD).searchParams.get("dropbox");
  if (result !== "linked") return result;
  return await started.person.as.action(api.integrations.dropbox.attach, {
    organizationId: started.team,
  });
}

export async function connect(
  setup: SetUp,
  person: Person = setup.owner,
  account = JORDAN,
  code = "c1",
) {
  return await comeBack(setup.t, await startLink(setup, person), code, account);
}

/** Runs what is due now, but not the check, hours later, for jobs that never report. */
export async function runScheduled(t: SetUp["t"]) {
  // A second at a time, up to about three hours: the pools (lib/pools.ts) check on their
  // work every minute or so, well before the six-hour give-up.
  await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000), 10_000);
}

export async function notify(t: SetUp["t"], accounts: string[], secret = SECRET) {
  const body = JSON.stringify({ list_folder: { accounts }, delta: { users: [1] } });
  return await t.fetch("/dropbox/events", {
    method: "POST",
    headers: { "x-dropbox-signature": await signatureOf(secret, body) },
    body,
  });
}

export const uploads = (t: SetUp["t"]) => t.run((ctx) => ctx.db.query("uploads").collect());
export const imports = (t: SetUp["t"]) => t.run((ctx) => ctx.db.query("dropboxImports").collect());

/** For tests in other files, which cannot reassign `refuseRefresh` themselves. */
export function setRefuseRefresh(value: typeof refuseRefresh) {
  refuseRefresh = value;
}

/** For tests in other files, which cannot reassign `pending` themselves. */
export function setPending(value: typeof pending) {
  pending = value;
}

/** The Better Auth account rows linked for Dropbox. */
export const dropboxAccounts = (t: SetUp["t"]) =>
  t.run(async (ctx) => {
    const found = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: "account",
      where: [{ field: "providerId", value: "dropbox" }],
      paginationOpts: { numItems: 50, cursor: null },
    })) as { page: { _id: string; userId: string; accessToken: string; refreshToken: string }[] };
    return found.page;
  });

/** Makes every linked Dropbox's access token run out now. */
export async function expireTokens(t: SetUp["t"]) {
  for (const one of await dropboxAccounts(t)) {
    await t.run((ctx) =>
      ctx.runMutation(components.betterAuth.adapter.updateOne, {
        input: {
          model: "account",
          where: [{ field: "_id", value: one._id }],
          update: { accessTokenExpiresAt: Date.now() },
        },
      }),
    );
  }
}
