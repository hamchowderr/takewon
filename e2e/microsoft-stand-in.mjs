// A stand-in for Microsoft, for the browser tests and local runs: its sign-in page (which
// signs in at once and sends the person back), its token requests, and the parts of
// Microsoft Graph the dashboard uses: who you are, the OneDrive Recordings folder, the
// whole OneDrive and its folders (for the files page), watches on the OneDrive, and the
// search that finds recordings other people shared with you.
// Nothing here is used by the product.
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { read, send, signInAtOnce } from "./stand-in-http.mjs";

import {
  MICROSOFT,
  MICROSOFT_PORT,
  MICROSOFT_USER,
  ONEDRIVE_TREE,
  oneDriveFile,
  recording,
  TEAMS_TEAM,
} from "./microsoft-data.mjs";

// Who is signed in, and what is in their Recordings folder. A browser test names its own
// account (POST /stand-in/user), since one account can be connected to only one team,
// and adds a recording as Teams would (POST /stand-in/recording).
let user = MICROSOFT_USER;
let files = [recording("past-1", "Client Kickoff", 2 * 24 * 60)];
// Recordings of other people's meetings, in their OneDrive, shared with the account.
let shared = [];
// Recordings of meetings held in a Teams channel, in the channel's files (SharePoint).
let channelFiles = [];
const watches = new Map();
// The OneDrive the files page reads, and the files added to it since each place in its
// changes (POST /stand-in/onedrive-file).
let tree = [...ONEDRIVE_TREE];
let added = [];
// What the Teams bot posted.
const posts = [];
const STARTED = Date.now().toString(36);

// Where an item of the OneDrive is, as Graph gives it on a single item or a folder's files
// (delta leaves it out): "/drive/root:/Raw footage" for something in Raw footage.
function withPath(item) {
  const names = [];
  let at = tree.find((one) => one.id === item.parentReference?.id);
  while (at && !at.root) {
    names.unshift(encodeURIComponent(at.name));
    at = tree.find((one) => one.id === at.parentReference?.id);
  }
  if (!item.parentReference) return item;
  const path = `/drive/root:${names.length ? `/${names.join("/")}` : ""}`;
  return { ...item, parentReference: { ...item.parentReference, path } };
}

const DOWNLOAD = "http://127.0.0.1:8766/clip.webm";
const json = async (request) => JSON.parse((await read(request)) || "{}");
const notFound = [404, { error: { code: "itemNotFound" } }];

/** A file with the address Graph gives for downloading it; not found when missing. */
const downloadable = (file) =>
  file ? [200, { ...file, "@microsoft.graph.downloadUrl": DOWNLOAD }] : notFound;

/** The item id after `prefix` in a Graph path. */
const idAfter = (path, prefix, suffix = "") =>
  decodeURIComponent(path.slice(prefix.length, suffix ? -suffix.length : undefined));

/**
 * Tells the watches Microsoft has that the OneDrive changed, as it does; `only` picks
 * which. Returns how many took the news (answered 202).
 */
async function tellWatches(only = () => true) {
  let told = 0;
  for (const [subscriptionId, watch] of watches) {
    if (!only(watch)) continue;
    const answer = await fetch(watch.notificationUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        value: [{ subscriptionId, clientState: watch.clientState, changeType: "updated" }],
      }),
    });
    if (answer.status === 202) told++;
  }
  return told;
}
const isFilesWatch = (watch) => String(watch.notificationUrl).endsWith("/onedrive/events");

/** Requests for one exact path, by "METHOD path", or "* path" for any method. */
const EXACT = new Map(
  Object.entries({
    async "POST /common/oauth2/v2.0/token"({ request }) {
      await read(request);
      // The id token names the account's organization, as Microsoft's does ("tid").
      const claims = Buffer.from(JSON.stringify({ tid: user.tid, oid: user.id })).toString(
        "base64url",
      );
      return [
        200,
        {
          access_token: "stand-in-access",
          refresh_token: "stand-in-refresh",
          id_token: `e30.${claims}.stand-in`,
          expires_in: 3600,
        },
      ];
    },
    // The Teams bot's own token.
    async "POST /botframework.com/oauth2/v2.0/token"({ request }) {
      await read(request);
      return [200, { access_token: "stand-in-bot", expires_in: 3600 }];
    },
    [`* /bot/v3/teams/${encodeURIComponent(TEAMS_TEAM.id)}`]: () => [
      200,
      { id: TEAMS_TEAM.id, name: TEAMS_TEAM.name },
    ],
    "* /stand-in/posts": () => [200, posts],
    "* /v1.0/organization": () => [
      200,
      { value: [{ id: user.tid, displayName: "Harbour Films Ltd" }] },
    ],
    async "POST /stand-in/user"({ request }) {
      user = { ...MICROSOFT_USER, ...(await json(request)) };
      files = [recording("past-1", "Client Kickoff", 2 * 24 * 60)];
      shared = [];
      channelFiles = [];
      tree = [...ONEDRIVE_TREE];
      added = [];
      return [200, user];
    },
    async "POST /stand-in/recording"({ request }) {
      const { id, topic } = await json(request);
      files.unshift(recording(id, topic, 0));
      await tellWatches();
      return [200, { watches: watches.size }];
    },
    "* /stand-in/onedrive-watches": () => [
      200,
      { count: [...watches.values()].filter(isFilesWatch).length },
    ],
    // Someone adds a file to a OneDrive folder; Microsoft tells the OneDrive files watches.
    async "POST /stand-in/onedrive-file"({ request }) {
      const { id, name, folderId } = await json(request);
      const item = oneDriveFile(id, name, folderId, "video/mp4");
      tree.push(item);
      added.push(item);
      return [200, { told: await tellWatches(isFilesWatch) }];
    },
    async "POST /stand-in/shared"({ request }) {
      const { id, topic, size } = await json(request);
      shared.unshift({ ...recording(id, topic, 0), size });
      return [200, { shared: shared.length }];
    },
    async "POST /stand-in/channel-recording"({ request }) {
      const { id, topic, size } = await json(request);
      channelFiles.unshift({ ...recording(id, topic, 0), size });
      // Microsoft does not tell OneDrive watches about channel files; the dashboard looks
      // every 15 minutes. To keep the test short, the stand-in nudges the watches instead.
      await tellWatches();
      return [200, { watches: watches.size }];
    },
    "* /v1.0/me/joinedTeams": () => [
      200,
      { value: [{ id: "team-video", displayName: "Video team" }] },
    ],
    "* /v1.0/teams/team-video/channels": () => [
      200,
      {
        value: [
          { id: "19:general", displayName: "General" },
          { id: "19:edits", displayName: "Edits" },
        ],
      },
    ],
    "* /v1.0/drives/drive-team/items/folder-channel:/Recordings:/children": () => [
      200,
      { value: channelFiles },
    ],
    "* /v1.0/me": () => [200, user],
    "* /v1.0/me/drive/special/recordings": () => [
      200,
      { id: "folder-rec", name: "Recordings", folder: {} },
    ],
    "* /v1.0/me/drive/items/folder-rec/children": () => [200, { value: files }],
    // The whole OneDrive in one page. No token: everything. "latest": nothing, just where
    // changes start. A number: what was added since then.
    "* /v1.0/me/drive/root/delta"({ url }) {
      const token = url.searchParams.get("token");
      const value =
        token === null ? tree : token === "latest" ? [] : added.slice(Number(token) || 0);
      return [
        200,
        {
          value,
          "@odata.deltaLink": `${MICROSOFT}/v1.0/me/drive/root/delta?token=${added.length}`,
        },
      ];
    },
    async "POST /v1.0/subscriptions"({ request }) {
      const body = await json(request);
      // Microsoft checks the address answers with its token before agreeing to the watch.
      const check = await fetch(`${body.notificationUrl}?validationToken=stand-in-check`, {
        method: "POST",
      }).catch(() => null);
      if (!check || (await check.text()) !== "stand-in-check") {
        return [400, { error: { code: "ValidationError" } }];
      }
      const id = randomUUID();
      watches.set(id, body);
      return [201, { id, expirationDateTime: body.expirationDateTime }];
    },
    "* /health": () => [200, { ok: true }],
  }),
);

const TEAM_ITEMS = "/v1.0/drives/drive-team/items/";
const COLLEAGUE_ITEMS = "/v1.0/drives/drive-colleague/items/";
const MY_ITEMS = "/v1.0/me/drive/items/";

/** Requests for a family of paths, tried in order: [matches(path, method), answer]. */
const FAMILIES = [
  // The parts of the Bot Framework API the dashboard uses: a team's channels, and posting
  // to one. Posts are kept for the tests to read.
  [
    (path) => path.startsWith("/bot/v3/teams/") && path.endsWith("/conversations"),
    () => [
      200,
      {
        conversations: [
          { id: TEAMS_TEAM.id, name: null },
          { id: "19:edits@thread.tacv2", name: "Edits" },
        ],
      },
    ],
  ],
  [
    (path, method) => path.startsWith("/bot/v3/conversations/") && method === "POST",
    async ({ request, path }) => {
      // Ids carry when the stand-in started: the local Convex database outlives it, and a
      // thread remembered from an earlier run must not answer to the same id.
      const id = `${STARTED}-${posts.length + 1}`;
      posts.push({ path, method: "POST", body: JSON.parse(await read(request)), id });
      return [201, { id }];
    },
  ],
  // Changing a message the bot posted, such as an approval card once it is decided.
  [
    (path, method) => path.startsWith("/bot/v3/conversations/") && method === "PUT",
    async ({ request, path }) => {
      posts.push({ path, method: "PUT", body: JSON.parse(await read(request)) });
      return [200, { id: decodeURIComponent(path.split("/").pop() ?? "") }];
    },
  ],
  [
    (path) => path.startsWith("/v1.0/teams/team-video/channels/") && path.endsWith("/filesFolder"),
    () => [
      200,
      {
        id: "folder-channel",
        name: "Channel",
        folder: {},
        parentReference: { driveId: "drive-team" },
      },
    ],
  ],
  [
    (path) => path.startsWith(TEAM_ITEMS),
    ({ path }) => downloadable(channelFiles.find((one) => one.id === idAfter(path, TEAM_ITEMS))),
  ],
  // The search that finds recordings other people shared with the account.
  [
    (path) => path.startsWith("/v1.0/me/drive/search("),
    () => [
      200,
      {
        value: shared.map((file) => ({
          id: `hit-${file.id}`,
          name: file.name,
          remoteItem: { id: file.id, parentReference: { driveId: "drive-colleague" } },
        })),
      },
    ],
  ],
  [
    (path) => path.startsWith(COLLEAGUE_ITEMS),
    ({ path }) => downloadable(shared.find((one) => one.id === idAfter(path, COLLEAGUE_ITEMS))),
  ],
  // One folder's files.
  [
    (path) => path.startsWith(MY_ITEMS) && path.endsWith("/children"),
    ({ path }) => {
      const id = idAfter(path, MY_ITEMS, "/children");
      return [200, { value: tree.filter((one) => one.parentReference?.id === id).map(withPath) }];
    },
  ],
  [
    (path) => path.startsWith(MY_ITEMS),
    ({ path }) => {
      const id = idAfter(path, MY_ITEMS);
      const file = files.find((one) => one.id === id) ?? tree.find((one) => one.id === id);
      return downloadable(file && withPath(file));
    },
  ],
  [
    (path) => path.startsWith("/v1.0/subscriptions/"),
    ({ path, request }) => {
      const id = idAfter(path, "/v1.0/subscriptions/");
      if (request.method === "DELETE") watches.delete(id);
      return [watches.has(id) || request.method === "DELETE" ? 200 : 404, { id }];
    },
  ],
];

/** The answer for a request other than signing in: [status, body]. */
function answerFor(path, method) {
  const exact = EXACT.get(`${method} ${path}`) ?? EXACT.get(`* ${path}`);
  if (exact) return exact;
  const family = FAMILIES.find(([matches]) => matches(path, method));
  return family ? family[1] : () => [404, { error: { code: "unknown" } }];
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", MICROSOFT);
  const path = url.pathname;
  if (path === "/common/oauth2/v2.0/authorize") return signInAtOnce(url, response);
  const [status, body] = await answerFor(path, request.method)({ request, url, path });
  send(response, status, body);
});

server.listen(MICROSOFT_PORT, "127.0.0.1");
