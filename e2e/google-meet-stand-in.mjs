// A stand-in for Google, for the browser tests and local runs: its sign-in page (which
// signs in at once and sends the person back), its token and user requests, and one
// account's Meet recordings with their Drive files, and the folders of that Drive with
// their videos, sounds and pictures. Nothing here is used by the product.
import { read, readJson, routeServer, signInAtOnce } from "./stand-in-http.mjs";

import {
  DRIVE_FOLDERS,
  GOOGLE,
  GOOGLE_PORT,
  GOOGLE_USER,
  codeNamedRecording,
  driveFile,
  driveFiles,
  meeting,
  oldRecording,
  sharedRecording,
} from "./google-meet-data.mjs";

const SCOPES =
  "openid email profile https://www.googleapis.com/auth/drive.meet.readonly https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file";
const FOLDER = "application/vnd.google-apps.folder";

// Who is signed in to Google. A browser test names its own account (POST /stand-in/user),
// since one Google account can be connected to only one team.
let user = GOOGLE_USER;
// The account's meetings: one from two days ago to start with; a test adds more.
let meetings = [meeting()];
// The Drive's own folders and files, and what changed in it since each page token (the
// token is how many changes there were when it was handed out).
let drive = driveFiles();
let made = [];
let changes = [];

// Drive's files Meet made: every meeting's recording, one from long ago, one someone else
// shared, and one Meet named only by its meeting code.
const recordings = () => [
  ...meetings.map((one) => one.file),
  oldRecording(),
  sharedRecording(),
  codeNamedRecording(),
];

const ownersOf = (file) => file.owners ?? [{ me: true }];

/**
 * Meet's recordings, newest first, in one page (all the browser tests need). The
 * narrowings the watcher adds for the person's own and for shared recordings are
 * honoured as Drive would: without them a check with shared recordings on took every
 * file in Drive as newly shared.
 */
function meetRecordings(q) {
  const notMine = q.includes("not 'me' in owners");
  const onlyMine = !notMine && q.includes("'me' in owners");
  const after = Date.parse(/createdTime > '([^']+)'/.exec(q)?.[1] ?? "");
  return recordings()
    .filter((one) => !notMine || ownersOf(one).every((owner) => owner.me === false))
    .filter((one) => !onlyMine || ownersOf(one).some((owner) => owner.me !== false))
    .filter((one) => !Number.isFinite(after) || Date.parse(one.createdTime) > after)
    .sort((a, b) => b.createdTime.localeCompare(a.createdTime));
}

/** The videos, sounds and pictures in the Drive, or in one folder of it. */
function driveMedia(q) {
  const parent = /'([^']+)' in parents/.exec(q)?.[1];
  return drive.filter(
    (one) =>
      /^(video|audio|image)\//.test(one.mimeType) && (!parent || one.parents.includes(parent)),
  );
}

/**
 * Drive's file list: the Drive's own folders when asked for folders; its media for the
 * watched-folders query, which asks for sounds too; otherwise Meet's recordings, which
 * asks for videos only.
 */
function listFiles(q) {
  if (q.includes(FOLDER)) return [...DRIVE_FOLDERS, ...made];
  if (q.includes("mimeType contains 'audio/'")) return driveMedia(q);
  return meetRecordings(q);
}

/** One Drive file or folder, by id. */
function oneFile({ path }) {
  const id = path.slice("/drive/v3/files/".length);
  const folder = [...DRIVE_FOLDERS, ...made].find((one) => one.id === id);
  if (folder) return [200, { mimeType: FOLDER, trashed: false, ...folder }];
  const found = [...recordings(), ...drive].find((one) => one.id === id);
  return found ? [200, found] : [404, {}];
}

const server = routeServer(GOOGLE, {
  exact: {
    "* /o/oauth2/v2/auth": ({ url, response }) => {
      signInAtOnce(url, response);
    },
    async "POST /token"({ request }) {
      await read(request);
      return [
        200,
        {
          access_token: "stand-in-access",
          refresh_token: "stand-in-refresh",
          expires_in: 3599,
          scope: SCOPES,
        },
      ];
    },
    "* /revoke": () => [200, {}],
    async "POST /stand-in/user"({ request }) {
      user = { ...GOOGLE_USER, ...(await readJson(request)) };
      meetings = [meeting()];
      drive = driveFiles();
      made = [];
      changes = [];
      return [200, user];
    },
    async "POST /stand-in/meeting"({ request }) {
      const { id, title } = await readJson(request);
      meetings.push(meeting(id, title, 0));
      return [200, { ok: true }];
    },
    "* /v1/userinfo": () => [200, user],
    // A file someone adds to a Drive folder: it shows up in Drive's list of changes.
    async "POST /stand-in/drive-file"({ request }) {
      const { name, folderId, size } = await readJson(request);
      const file = driveFile(
        `driveMediaAdded${drive.length}0000`,
        name,
        "video/mp4",
        folderId,
        size,
      );
      drive.push(file);
      changes.push({ fileId: file.id, removed: false, file });
      return [200, file];
    },
    "* /drive/v3/changes/startPageToken": () => [200, { startPageToken: String(changes.length) }],
    "* /drive/v3/changes"({ url }) {
      const from = Number(url.searchParams.get("pageToken") ?? "0") || 0;
      return [200, { changes: changes.slice(from), newStartPageToken: String(changes.length) }];
    },
    // Folders the app makes for finished clips.
    async "POST /drive/v3/files"({ request }) {
      const body = await readJson(request);
      const folder = { id: `driveFolderMade${made.length}000000`, mimeType: FOLDER, ...body };
      made.push(folder);
      return [200, folder];
    },
    "* /drive/v3/files": ({ url }) => [200, { files: listFiles(url.searchParams.get("q") ?? "") }],
    "* /health": () => [200, { ok: true }],
  },
  families: [[(path) => /^\/drive\/v3\/files\/[^/]+$/.test(path), oneFile]],
  missing: [404, { message: "unknown" }],
});

server.listen(GOOGLE_PORT, "127.0.0.1");
