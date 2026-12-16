// Stand-ins for the browser tests: a file server that supports seeking, and a toolkit
// (the fork, with its storage requests) that answers every job at once. Nothing here is used by the product itself. The agent
// server is the real one, with its model played back (see playwright.config.ts).
//
// Two toolkit jobs run for real, as the toolkit runs them, so the agent sees and measures
// the clip: Python (/v1/code/execute/python) and FFmpeg compose (/v1/ffmpeg/compose).
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import "./stand-in-files.mjs";
import { compose, cutsIn, probe, python } from "./stand-in-jobs.mjs";
import {
  CLIPS,
  clipFor,
  copied,
  FILES,
  folders,
  joined,
  ownClip,
  partUploads,
  TOOLKIT_PORT,
} from "./stand-in-media.mjs";

let failing = null;
// Jobs held back until a test lets them go, so a page can be seen while a step works.
let holding = null;
let held = [];

/** The toolkit's usual answers: plain, and for a job. */
const ok = (response) => ({ code: 200, response, message: "success" });
const jobDone = (response) => ({ code: 200, job_id: "stand-in", response, message: "success" });

/** The fork's uploads in parts, one answer per step; null when a part is missing. */
const PART_STEPS = {
  start(body) {
    const uploadId = `parts-${partUploads.size + joined.size + 1}`;
    partUploads.set(uploadId, { key: body.key, parts: new Map() });
    return { key: body.key, upload_id: uploadId };
  },
  sign(body) {
    return {
      parts: body.part_numbers.map((number) => ({
        part_number: number,
        url: `${FILES}/${body.key}?uploadId=${body.upload_id}&partNumber=${number}`,
      })),
      expires_in: body.expires_in ?? 3600,
    };
  },
  complete(body) {
    const upload = partUploads.get(body.upload_id);
    const sent = body.parts.every(
      (part) => upload?.parts.has(part.part_number) && part.etag === `"part-${part.part_number}"`,
    );
    if (!sent) return null;
    joined.set(body.key, {
      parts: body.parts.length,
      bytes: [...upload.parts.values()].reduce((sum, bytes) => sum + bytes, 0),
    });
    partUploads.delete(body.upload_id);
    return { key: body.key, etag: `stand-in-${body.parts.length}` };
  },
  abort(body) {
    partUploads.delete(body.upload_id);
    return { key: body.key, cancelled: true };
  },
};

function uploadInParts(url, body) {
  const step = url.slice("/v1/storage/upload/".length);
  if (!Object.hasOwn(PART_STEPS, step)) return ok(null);
  const answer = PART_STEPS[step](body);
  return answer === null
    ? { code: 400, response: null, message: "A part is missing." }
    : ok(answer);
}

/** A copy lands in the bucket, with every folder on its way. */
function keepCopy(body) {
  const to = String(body.destination);
  copied.set(to, { key: to, etag: "stand-in", size: 48_213, last_modified: Date.now() });
  const parts = to
    .replace(/^teams\/[^/]+\//, "")
    .split("/")
    .slice(0, -1);
  for (let depth = 1; depth <= parts.length; depth++) {
    folders.add(`${parts.slice(0, depth).join("/")}/`);
  }
}

/** The files kept under `asked`: with folders asked for, only those straight inside. */
const filesUnder = (asked, onlyInside) =>
  [...copied.values()].filter(
    (file) =>
      file.key.startsWith(asked) && (!onlyInside || !file.key.slice(asked.length).includes("/")),
  );

/** The folders straight inside `prefix`, named inside the team's own `team` folder. */
const foldersInside = (team, prefix) =>
  [...folders]
    .filter(
      (key) =>
        key.startsWith(prefix) && key !== prefix && !key.slice(prefix.length, -1).includes("/"),
    )
    .map((key) => `${team}${key}`)
    .sort();

/**
 * Where a storage request asks about. The dashboard keeps each team inside teams/<id>/;
 * every team here gets the same folders, kept from inside its own.
 */
function placeOf(body) {
  const asked = String(body.prefix ?? "");
  const team = /^teams\/[^/]+\//.exec(asked)?.[0] ?? "";
  return { asked, team, prefix: asked.slice(team.length) };
}

/** The bucket's answer to each storage request, by its name after /v1/storage/. */
const STORAGE = {
  info: () => ({ provider: "s3", bucket: "stand-in", endpoint: FILES, public_url: null }),
  sign: (body) => ({ url: `${FILES}/${body.key}`, method: body.method ?? "GET" }),
  "sign/many": (body) => ({
    links: (body.keys ?? []).map((key) => ({ key, url: `${FILES}/${key}` })),
    method: body.method ?? "GET",
    expires_in: body.expires_in ?? 3600,
  }),
  list(body) {
    const { asked, team, prefix } = placeOf(body);
    return {
      files: filesUnder(asked, body.folders),
      folders: foldersInside(team, prefix),
      next_token: null,
    };
  },
  exists: () => ({ exists: false }),
  copy(body) {
    keepCopy(body);
    return { key: body.destination, etag: "stand-in" };
  },
  delete: (body) => ({ deleted: body.keys ?? [], failed: [] }),
  folder(body) {
    const { prefix } = placeOf(body);
    if (prefix) folders.add(prefix);
    return { prefix: body.prefix };
  },
};

/** The fork's storage requests: its bucket is the file server above. */
function storage(url, body) {
  const name = url.slice("/v1/storage/".length);
  return ok(Object.hasOwn(STORAGE, name) ? STORAGE[name](body) : null);
}

/**
 * A video from a link (yt-dlp). A link with "needs-sign-in" in it answers like YouTube
 * does to a server with no cookies.
 */
function download(body) {
  if (String(body.media_url).includes("needs-sign-in") && !body.cookie) {
    return {
      status: 500,
      json: {
        code: 500,
        message: "ERROR: [youtube] abc: Sign in to confirm you're not a bot. Use --cookies",
      },
    };
  }
  const key = String(body.filename ?? "video.mp4").replace(/\.mp4$/, ".webm");
  return ok({
    media: {
      media_url: `${FILES}/${key}`,
      title: "Crew interview reel",
      ext: "webm",
      width: 180,
      height: 320,
      duration: 6,
    },
  });
}

/** Make Thumbnails: each version for each platform, named as the toolkit names them. */
function thumbnails(body) {
  const job = randomUUID();
  const images = [];
  for (let version = 1; version <= (body.versions ?? 1); version++) {
    for (const platform of body.platforms ?? []) {
      images.push({
        platform,
        version,
        layout: body.layout,
        url: `${FILES}/stand-in/${job}_v${version}_thumbnail_${platform}.jpg`,
      });
    }
  }
  return jobDone({ layout: body.layout, images });
}

/** A carousel answers with a file per slide, its PDF and its zip, named after the job. */
function carousel(body) {
  // Named after the job, as the toolkit names its files, so Takewon gives them readable names.
  const job = randomUUID();
  const slides = (body.slides ?? []).map(
    (_, at) => `${FILES}/stand-in/carousel/${job}_slide-${String(at + 1).padStart(2, "0")}.png`,
  );
  return jobDone({
    slides,
    pdf_url: `${FILES}/stand-in/carousel/${job}_carousel.pdf`,
    zip_url: `${FILES}/stand-in/carousel/${job}_slides.zip`,
    count: slides.length,
    layout: body.layout ?? "headline",
  });
}

/** A split answers with its clips, a thumbnail with a still; anything else with one file. */
function oneFile(url) {
  if (url.startsWith("/v1/video/split")) {
    return jobDone(CLIPS.map((name) => ({ file_url: `${FILES}/${name}.webm` })));
  }
  if (url.startsWith("/v1/video/thumbnail")) return jobDone(`${FILES}/still.jpg`);
  // A trim's cut sits inside the bucket, as the toolkit puts it, so it can be kept in Finished/.
  if (url.startsWith("/v1/video/trim")) return jobDone(`${FILES}/stand-in/tighter-cut.webm`);
  return jobDone(`${FILES}/tighter-cut.webm`);
}

/** Real footage for a recording, and the talk, which is longer than the stand-in clip. */
const realFootage = (body) => ownClip || /talk/.test(String(body.media_url ?? ""));

/**
 * The toolkit's routes, first match wins. Each answers with the JSON to send, or
 * { status, json } for another status than 200.
 */
const ROUTES = [
  // What the fork's health route says about a 4-CPU box with a little work on.
  [
    "/v1/toolkit/health",
    () =>
      ok({
        build_number: "214",
        cpus: 4,
        cpu_percent: 38.5,
        memory: { used: 2_900_000_000, limit: 8_000_000_000 },
        disk: { free: 59_000_000_000, total: 100_000_000_000 },
        uptime_seconds: 273_600,
        queue: { shared: true, waiting: 1, workers: 4, busy: 2 },
        jobs: { queued: 1, running: 2, done: 318 },
      }),
  ],
  ["/v1/toolkit/authenticate", () => ({ code: 200, response: "Authorized", build_number: "204" })],
  ["/v1/BETA/media/download", (body) => download(body)],
  ["/v1/storage/upload/", (body, url) => uploadInParts(url, body)],
  ["/v1/storage/", (body, url) => storage(url, body)],
  // Real footage: its details and cuts read from the file itself.
  [
    "/v1/media/metadata",
    async (body) =>
      realFootage(body)
        ? ok(await probe(clipFor(String(body.media_url))))
        : // What the toolkit reads from a file: the stand-in clip's own details.
          ok({
            duration: 6,
            format: "matroska,webm",
            has_video: true,
            has_audio: false,
            width: 180,
            height: 320,
            fps: 25,
            video_codec: "vp9",
          }),
  ],
  [
    "/v1/media/look",
    async (body, url) =>
      ownClip ? ok({ media: await cutsIn(clipFor(String(body.media_url))) }) : oneFile(url),
  ],
  // The footage check measures the stand-in clip: small, upright, with no sound.
  [
    "/v1/media/check",
    () =>
      ok({
        duration: 6,
        has_video: true,
        has_audio: false,
        width: 180,
        height: 320,
        rotation: 0,
        fps: 25,
        checked_seconds: 6,
        black: [],
        frozen: [],
      }),
  ],
  // A transcription kept as files at the toolkit, as with response_type "cloud".
  [
    "/v1/media/transcribe",
    (body) =>
      jobDone({
        text: null,
        srt: null,
        segments: null,
        text_url: null,
        srt_url: null,
        segments_url: `${FILES}/${/talk/.test(String(body.media_url ?? "")) ? "segments-talk" : "segments"}.json`,
      }),
  ],
  ["/v1/image/thumbnail", (body) => thumbnails(body)],
  ["/v1/image/carousel", (body) => carousel(body)],
];

/** Requests a test sends to steer the stand-in, by exact address. */
const CONTROLS = {
  // A test can make one endpoint refuse its jobs until it says otherwise:
  // POST /__stand-in/fail {"path": "/v1/video/thumbnail"}, and {"path": null} to stop.
  "/__stand-in/fail": (body) => {
    failing = body.path ?? null;
    return { failing };
  },
  // A test can hold one endpoint's jobs, so its step stays working:
  // POST /__stand-in/hold {"path": "/v1/video/trim"}, and {"path": null} to let them go.
  "/__stand-in/hold": (body) => {
    holding = body.path ?? null;
    if (!holding) for (const go of held.splice(0)) go();
    return { holding };
  },
  // What reached the bucket through uploads in parts, for a test to check.
  "/__stand-in/joined": () => Object.fromEntries(joined),
};

/** Runs Python and FFmpeg compose for real; null for every other route. */
async function runForReal(url, body) {
  const real = url.startsWith("/v1/code/execute/python")
    ? python
    : url.startsWith("/v1/ffmpeg/compose")
      ? compose
      : null;
  if (!real) return null;
  try {
    return jobDone(await real(body));
  } catch (error) {
    return { status: 500, json: { code: 500, message: String(error) } };
  }
}

/** What the stand-in toolkit answers a request with. */
async function answer(url, body) {
  const done = await runForReal(url, body);
  if (done) return done;
  if (Object.hasOwn(CONTROLS, url)) return CONTROLS[url](body);
  if (holding && url.startsWith(holding)) await new Promise((go) => held.push(go));
  if (failing && url.startsWith(failing)) {
    return {
      status: 400,
      json: { code: 400, message: "The picture time is past the end of the video." },
    };
  }
  const route = ROUTES.find(([prefix]) => url.startsWith(prefix));
  return route ? await route[1](body, url) : oneFile(url);
}

createServer((request, response) => {
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", async () => {
    let body = {};
    try {
      body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    } catch {}
    const given = await answer(request.url, body);
    const { status, json } = given && "status" in given ? given : { status: 200, json: given };
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(json));
  });
}).listen(TOOLKIT_PORT, "127.0.0.1");
