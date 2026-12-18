// A stand-in for Dropbox, for the browser tests and local runs: its sign-in page (which
// signs in at once and sends the person back), its token requests, and the parts of its
// API the dashboard uses: who you are, folder listings and their changes, download links,
// and sending files in. It signs its notices with the app secret, as Dropbox does.
// Nothing here is used by the product.
import { createHmac } from "node:crypto";
import { read, readJson, routeServer, signInAtOnce } from "./stand-in-http.mjs";

import {
  DROPBOX,
  DROPBOX_ACCOUNT,
  DROPBOX_PORT,
  DROPBOX_SECRET,
  dropboxFile,
  dropboxFolder,
} from "./dropbox-data.mjs";

function startingTree() {
  return [
    dropboxFolder("/Raw footage"),
    dropboxFolder("/Raw footage/Day 1"),
    dropboxFolder("/Marketing", true),
    dropboxFile("/Raw footage/Day 1/Interview.mov", 48_000_000, 3),
    dropboxFile("/Raw footage/Voiceover.wav", 9_000_000, 5),
    dropboxFile("/Raw footage/Brief.pdf", 90_000, 5),
    dropboxFile("/Marketing/Logo.png", 40_000, 2),
  ];
}

// Who is signed in, and what is in their Dropbox. A browser test names its own account
// (POST /stand-in/account), since one Dropbox can be connected to only one team, and adds
// a file as someone dropping it into a folder would (POST /stand-in/file).
let account = DROPBOX_ACCOUNT;
let tree = startingTree();
// Changes not yet read through a folder's cursor.
let pending = [];
// Where the dashboard's notices go, learned from its sign-in.
let notify = null;
const received = [];

const under = (path, entry) => {
  const p = String(path).toLowerCase();
  return p === "" || entry.path_lower.startsWith(`${p}/`);
};

const DOWNLOAD = "http://127.0.0.1:8766/clip.webm";

/** True when `entry` sits straight inside the folder `at` (not deeper). */
const straightInside = (at, entry) => !entry.path_lower.slice(String(at).length + 1).includes("/");

/** Dropbox tells the app which accounts changed, signed with the app's secret. */
async function tellApp() {
  if (!notify) return null;
  const body = JSON.stringify({ list_folder: { accounts: [account.account_id] } });
  return fetch(notify, {
    method: "POST",
    headers: {
      "x-dropbox-signature": createHmac("sha256", DROPBOX_SECRET).update(body).digest("hex"),
    },
    body,
  }).catch(() => null);
}

/** Sending a file in: in one go, or as an upload session. Kept for the tests to read. */
function upload(call, request, raw) {
  const arg = JSON.parse(request.headers["dropbox-api-arg"] ?? "{}");
  received.push({ call, arg, bytes: raw.length });
  if (call === "files/upload_session/start") return [200, { session_id: "s1" }];
  if (call === "files/upload_session/append_v2") return [200, null];
  return [200, { path_display: (arg.commit ?? arg).path }];
}

/** The API calls the dashboard makes, by name after /2/: [status, body]. */
const CALLS = {
  "users/get_current_account": () => [200, account],
  "auth/token/revoke": () => [200, null],
  "files/get_metadata"(body) {
    const found = tree.find((one) => one.path_lower === String(body.path).toLowerCase());
    return found ? [200, found] : [409, { error_summary: "path/not_found/" }];
  },
  "files/list_folder"(body) {
    const entries = tree.filter(
      (one) => under(body.path, one) && (body.recursive || straightInside(body.path, one)),
    );
    return [200, { entries, cursor: `list:${body.path}`, has_more: false }];
  },
  "files/list_folder/get_latest_cursor"(body) {
    pending = pending.filter((one) => !under(body.path, one));
    // A folder watched on its own (not the folders inside it) gets a "flat" cursor.
    return [200, { cursor: `watch${body.recursive ? "" : "flat"}:${body.path}` }];
  },
  "files/list_folder/continue"(body) {
    const flat = String(body.cursor).startsWith("watchflat:");
    const at = String(body.cursor).replace(/^watch(flat)?:/, "");
    const mine = pending.filter((one) => under(at, one) && (!flat || straightInside(at, one)));
    pending = pending.filter((one) => !mine.includes(one));
    return [200, { entries: mine, cursor: body.cursor, has_more: false }];
  },
  "files/get_temporary_link": () => [200, { link: DOWNLOAD }],
};

const MISSING = [404, { error_summary: "unknown/" }];

/** A call to Dropbox's API, under /2/. */
async function apiCall({ request, path }) {
  const call = path.slice(3);
  const raw = await read(request);
  if (call.startsWith("files/upload")) return upload(call, request, raw);
  return Object.hasOwn(CALLS, call) ? CALLS[call](raw ? JSON.parse(raw) : {}) : MISSING;
}

const server = routeServer(DROPBOX, {
  exact: {
    "* /oauth2/authorize": ({ url, response }) => {
      notify = `${signInAtOnce(url, response).origin}/dropbox/events`;
    },
    async "POST /oauth2/token"({ request }) {
      await read(request);
      return [
        200,
        {
          access_token: "stand-in-access",
          refresh_token: "stand-in-refresh",
          expires_in: 14_400,
          account_id: account.account_id,
        },
      ];
    },
    async "POST /stand-in/account"({ request }) {
      account = { ...DROPBOX_ACCOUNT, ...(await readJson(request)) };
      tree = startingTree();
      pending = [];
      return [200, account];
    },
    async "POST /stand-in/file"({ request }) {
      const { path: filePath, size } = await readJson(request);
      const added = dropboxFile(filePath, size);
      tree.push(added);
      pending.push(added);
      const answer = await tellApp();
      return [200, { told: answer?.status ?? 0 }];
    },
    "* /stand-in/received": () => [200, received],
    "* /health": () => [200, { ok: true }],
  },
  families: [[(path) => path.startsWith("/2/"), apiCall]],
  missing: MISSING,
});

server.listen(DROPBOX_PORT, "127.0.0.1");
