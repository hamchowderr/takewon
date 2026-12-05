// A stand-in for Google, for the browser tests and local runs: its sign-in page (which
// signs in at once and sends the person back), its token and user requests, and one
// account's Meet recordings with their Drive files, and the folders of that Drive with
// their videos, sounds and pictures. Nothing here is used by the product.
import { createServer } from "node:http";

import {
  DRIVE_FOLDERS,
  GOOGLE,
  GOOGLE_PORT,
  GOOGLE_USER,
  codeNamedEvent,
  codeNamedRecording,
  driveFile,
  driveFiles,
  meeting,
  oldRecording,
  sharedRecording,
} from "./google-meet-data.mjs";

const SCOPES =
  "openid email profile https://www.googleapis.com/auth/meetings.space.readonly https://www.googleapis.com/auth/drive.meet.readonly https://www.googleapis.com/auth/calendar.events.readonly https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file";
const FOLDER = "application/vnd.google-apps.folder";

function read(request) {
  return new Promise((resolve) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => resolve(body));
  });
}

function send(response, status, value) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
}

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

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", GOOGLE);
  if (url.pathname === "/o/oauth2/v2/auth") {
    const back = new URL(url.searchParams.get("redirect_uri") ?? "");
    back.searchParams.set("code", "stand-in-code");
    back.searchParams.set("state", url.searchParams.get("state") ?? "");
    response.writeHead(302, { location: back.toString() });
    return response.end();
  }
  if (url.pathname === "/token" && request.method === "POST") {
    await read(request);
    return send(response, 200, {
      access_token: "stand-in-access",
      refresh_token: "stand-in-refresh",
      expires_in: 3599,
      scope: SCOPES,
    });
  }
  if (url.pathname === "/revoke") return send(response, 200, {});
  if (url.pathname === "/stand-in/user" && request.method === "POST") {
    user = { ...GOOGLE_USER, ...JSON.parse((await read(request)) || "{}") };
    meetings = [meeting()];
    drive = driveFiles();
    made = [];
    changes = [];
    return send(response, 200, user);
  }
  if (url.pathname === "/stand-in/meeting" && request.method === "POST") {
    const { id, title } = JSON.parse((await read(request)) || "{}");
    meetings.push(meeting(id, title, 0));
    return send(response, 200, { ok: true });
  }
  if (url.pathname === "/v1/userinfo") return send(response, 200, user);
  if (url.pathname === "/v2/conferenceRecords") {
    // Only end_time>="..." is understood, which is all the dashboard asks.
    const since = Date.parse(/end_time>="([^"]+)"/.exec(url.searchParams.get("filter") ?? "")?.[1]);
    return send(response, 200, {
      conferenceRecords: meetings
        .map((one) => one.conference)
        .filter((one) => !Number.isFinite(since) || Date.parse(one.endTime) >= since),
    });
  }
  const recordingsOf = /^\/v2\/(conferenceRecords\/[^/]+)\/recordings$/.exec(url.pathname);
  if (recordingsOf) {
    return send(response, 200, {
      recordings: meetings
        .filter((one) => one.conference.name === recordingsOf[1])
        .map((one) => one.recording),
    });
  }
  const oneRecording = /^\/v2\/(conferenceRecords\/.+\/recordings\/.+)$/.exec(url.pathname);
  if (oneRecording) {
    const found = meetings.find((one) => one.recording.name === oneRecording[1]);
    return found ? send(response, 200, found.recording) : send(response, 404, {});
  }
  // Drive's files Meet made: every meeting's recording, one from long ago, one someone else
  // shared, and one Meet named only by its meeting code.
  const files = () => [
    ...meetings.map((one) => one.file),
    oldRecording(),
    sharedRecording(),
    codeNamedRecording(),
  ];
  // A file someone adds to a Drive folder: it shows up in Drive's list of changes.
  if (url.pathname === "/stand-in/drive-file" && request.method === "POST") {
    const { name, folderId, size } = JSON.parse((await read(request)) || "{}");
    const file = driveFile(`driveMediaAdded${drive.length}0000`, name, "video/mp4", folderId, size);
    drive.push(file);
    changes.push({ fileId: file.id, removed: false, file });
    return send(response, 200, file);
  }
  if (url.pathname === "/drive/v3/changes/startPageToken") {
    return send(response, 200, { startPageToken: String(changes.length) });
  }
  if (url.pathname === "/drive/v3/changes") {
    const from = Number(url.searchParams.get("pageToken") ?? "0") || 0;
    return send(response, 200, {
      changes: changes.slice(from),
      newStartPageToken: String(changes.length),
    });
  }
  const q = url.searchParams.get("q") ?? "";
  // Folders the app makes for finished clips, and the Drive's own folders when asked for.
  if (url.pathname === "/drive/v3/files" && request.method === "POST") {
    const body = JSON.parse((await read(request)) || "{}");
    const folder = { id: `driveFolderMade${made.length}000000`, mimeType: FOLDER, ...body };
    made.push(folder);
    return send(response, 200, folder);
  }
  if (url.pathname === "/drive/v3/files" && q.includes(FOLDER)) {
    return send(response, 200, { files: [...DRIVE_FOLDERS, ...made] });
  }
  // The watched-folders query asks for sounds too; Meet's recordings query asks for videos only.
  if (url.pathname === "/drive/v3/files" && q.includes("mimeType contains 'audio/'")) {
    const parent = /'([^']+)' in parents/.exec(q)?.[1];
    return send(response, 200, {
      files: drive.filter(
        (one) =>
          /^(video|audio|image)\//.test(one.mimeType) && (!parent || one.parents.includes(parent)),
      ),
    });
  }
  if (url.pathname === "/drive/v3/files") {
    // One page, newest first, is all the browser tests need. The two narrowings the
    // watcher adds for shared recordings are honoured as Drive would: without them a check
    // with shared recordings on took every file in Drive as newly shared.
    const q = url.searchParams.get("q") ?? "";
    const notMine = q.includes("not 'me' in owners");
    const after = Date.parse(/createdTime > '([^']+)'/.exec(q)?.[1] ?? "");
    return send(response, 200, {
      files: files()
        .filter(
          (one) => !notMine || (one.owners ?? [{ me: true }]).every((owner) => owner.me === false),
        )
        .filter((one) => !Number.isFinite(after) || Date.parse(one.createdTime) > after)
        .sort((a, b) => b.createdTime.localeCompare(a.createdTime)),
    });
  }
  const file = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
  if (file) {
    const folder = [...DRIVE_FOLDERS, ...made].find((one) => one.id === file[1]);
    if (folder) return send(response, 200, { mimeType: FOLDER, trashed: false, ...folder });
    const found = [...files(), ...drive].find((one) => one.id === file[1]);
    return found ? send(response, 200, found) : send(response, 404, {});
  }
  // The calendar: the one event that names the code-named recording. Every month asked
  // gets it, which is all the browser tests need.
  if (url.pathname === "/calendar/v3/calendars/primary/events") {
    return send(response, 200, { items: [codeNamedEvent()] });
  }
  if (url.pathname === "/health") return send(response, 200, { ok: true });
  send(response, 404, { message: "unknown" });
});

server.listen(GOOGLE_PORT, "127.0.0.1");
