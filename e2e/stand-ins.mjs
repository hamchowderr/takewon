// Stand-ins for the browser tests: a file server that supports seeking, and a toolkit
// (the fork, with its storage requests) that answers every job at once. Nothing here is used by the product itself. The agent
// server is the real one, with its model played back (see playwright.config.ts).
//
// Two toolkit jobs run for real, as the toolkit runs them, so the agent sees and measures
// the clip: Python (/v1/code/execute/python) and FFmpeg compose (/v1/ffmpeg/compose).
import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

export const FILES_PORT = 8766;
export const TOOLKIT_PORT = 8767;
export const FILES = `http://127.0.0.1:${FILES_PORT}`;
export const CLIPS = ["opening-hello", "why-the-station-matters"];
/** What the stand-in transcribe says was said in any file. */
/** What every caption file in the stand-in bucket says, as SRT. */
export const CAPTIONS =
  "1\n00:00:01,000 --> 00:00:02,500\nWelcome back to the station.\n\n2\n00:00:03,000 --> 00:00:05,000\nToday we talk about pricing your edits.\n";

/** Each word with its timing, as Whisper gives them with word timestamps. */
const timedWords = (text, start, step) =>
  text
    .trim()
    .split(" ")
    .map((word, index) => ({
      word: ` ${word}`,
      start: start + index * step,
      end: start + index * step + step * 0.8,
    }));

export const SEGMENTS = [
  {
    id: 0,
    start: 0,
    end: 2.5,
    text: " Welcome back to the station.",
    tokens: [1],
    words: timedWords("Welcome back to the station.", 0, 0.5),
  },
  {
    id: 1,
    start: 2.5,
    end: 6,
    text: " Today we talk about pricing your edits.",
    tokens: [2],
    words: timedWords("Today we talk about pricing your edits.", 2.5, 0.5),
  },
];

/**
 * What was said in a file with "talk" in its name: a 40-second talk about pricing, with
 * stronger and weaker moments, for picking the best of them.
 */
const TALK_LINES = [
  [0, "Welcome back to the station, everyone."],
  [3, "Today we talk about pricing your edits."],
  [6.5, "Never quote a price on the first call."],
  [10, "Ask what the video has to do for them first, then price the result, not the hours."],
  [17, "Most creators charge far too little for their work."],
  [21, "I doubled my rate last spring and lost one client out of twelve."],
  [27, "Anyway, that is about it for the intro."],
  [31, "So send me your questions and we will get to them next week."],
];
export const TALK_SEGMENTS = TALK_LINES.map(([start, text], id) => {
  const words = text.split(" ").length;
  const next = TALK_LINES[id + 1]?.[0] ?? start + words * 0.4 + 0.5;
  const step = Math.min(0.4, (next - start - 0.4) / words);
  return {
    id,
    start,
    end: start + words * step,
    text: ` ${text}`,
    tokens: [id + 1],
    words: timedWords(text, start, step),
  };
});

const clip = fileURLToPath(new URL("./fixtures/clip.webm", import.meta.url));
// For a screen recording on real footage: STAND_IN_CLIP is served instead of the short
// clip, and STAND_IN_PLAIN for any name with "plain" in it. Their details and camera cuts
// are then read from the files themselves.
const ownClip = process.env.STAND_IN_CLIP ?? null;
const plainClip = process.env.STAND_IN_PLAIN ?? null;
// The short clip has no sound; a name with "voiced" in it gets one that does, as a take
// of someone talking would.
const voiced = join(mkdtempSync(join(tmpdir(), "takewon-e2e-voiced-")), "voiced.webm");
execFileSync(
  "ffmpeg",
  [
    "-y",
    ...["-f", "lavfi", "-i", "testsrc=size=320x180:rate=25:duration=6"],
    ...["-f", "lavfi", "-i", "sine=frequency=220:duration=6"],
    ...["-c:v", "libvpx", "-b:v", "300k", "-c:a", "libopus", "-shortest", voiced],
  ],
  { stdio: "ignore" },
);
// A file with "talk" in its name is 40 seconds long, as long as what TALK_SEGMENTS says.
const talk = join(mkdtempSync(join(tmpdir(), "takewon-e2e-talk-")), "talk.webm");
execFileSync(
  "ffmpeg",
  [
    "-y",
    ...["-f", "lavfi", "-i", "testsrc=size=180x320:rate=15:duration=40"],
    ...["-f", "lavfi", "-i", "sine=frequency=220:duration=40"],
    ...["-c:v", "libvpx", "-b:v", "150k", "-c:a", "libopus", "-shortest", talk],
  ],
  { stdio: "ignore" },
);
const clipFor = (url) =>
  /talk/.test(url)
    ? talk
    : /voiced/.test(url)
      ? voiced
      : plainClip && /plain/.test(url)
        ? plainClip
        : (ownClip ?? clip);
const still = fileURLToPath(new URL("./fixtures/still.jpg", import.meta.url));
// Thumbnails the Make Thumbnails step "made": real renders of the toolkit's layouts, one
// for each version, served for any file whose name says which thumbnail it is.
const thumbnailOf = (url) => {
  const version = /thumbnail.*?v([1-3])(?![0-9])/i.exec(decodeURIComponent(url))?.[1];
  return version
    ? fileURLToPath(new URL(`./fixtures/thumbnails/youtube-v${version}.jpg`, import.meta.url))
    : null;
};
// Files the real jobs make, served at /stand-in/made/<name>: inside the bucket, as the
// toolkit puts them, so they can be kept in Finished/ like any other.
const made = mkdtempSync(join(tmpdir(), "takewon-e2e-made-"));
let jobs = 0;
// The bucket's folders, so a folder can be picked and made. Files are not kept.
const folders = new Set(["podcast/", "podcast/raw/"]);
// Files copied inside the bucket, such as finished files kept in Finished/<automation>/,
// by their whole key, so a list shows them where they were put.
const copied = new Map();

// Parts sent to the bucket for uploads in parts: upload id -> { key, parts: part -> bytes }.
const partUploads = new Map();
// Uploads in parts that were put together: key -> { parts, bytes }.
const joined = new Map();

const TYPES = { png: "image/png", jpg: "image/jpeg", mp3: "audio/mpeg", mp4: "video/mp4" };

function run(command, args) {
  return new Promise((resolve, reject) =>
    execFile(command, args, { timeout: 120_000, maxBuffer: 1 << 24 }, (error, stdout, stderr) =>
      error ? reject(new Error(stderr || error.message)) : resolve(stdout),
    ),
  );
}

/** /v1/code/execute/python: the code becomes the body of a function, as the toolkit does. */
async function python(body) {
  const indented = String(body.code)
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
  const script = join(made, `job-${++jobs}.py`);
  writeFileSync(
    script,
    `import json\ndef execute_code():\n${indented}\nprint(json.dumps({"result": execute_code()}))\n`,
  );
  return JSON.parse(await run("python3", [script]));
}

/** A file's details, as the toolkit's metadata request gives them. */
async function probe(file) {
  const read = JSON.parse(
    await run("ffprobe", ["-v", "error", "-show_format", "-show_streams", "-of", "json", file]),
  );
  const video = read.streams.find((one) => one.codec_type === "video");
  return {
    duration: Number(read.format.duration),
    format: read.format.format_name,
    has_video: Boolean(video),
    has_audio: read.streams.some((one) => one.codec_type === "audio"),
    width: video?.width,
    height: video?.height,
    fps: 25,
    video_codec: video?.codec_name,
  };
}

/** A file's camera cuts, found by FFmpeg's scene change score. */
async function cutsIn(file) {
  const log = await new Promise((resolve) =>
    execFile(
      "ffmpeg",
      ["-i", file, "-filter:v", "select='gt(scene,0.3)',showinfo", "-f", "null", "-"],
      { timeout: 120_000, maxBuffer: 1 << 24 },
      (_error, _stdout, stderr) => resolve(stderr),
    ),
  );
  const cuts = [...String(log).matchAll(/pts_time:([\d.]+)/g)].map((match) => Number(match[1]));
  return { duration: (await probe(file)).duration, cuts };
}

/** /v1/ffmpeg/compose: the same command the toolkit builds, with its files served here. */
async function compose(body) {
  const flags = (options = []) =>
    options.flatMap((o) => (o.argument == null ? [o.option] : [o.option, String(o.argument)]));
  const args = ["-y", ...flags(body.global_options)];
  for (const input of body.inputs) args.push(...flags(input.options), "-i", input.file_url);
  if (body.filters?.length)
    args.push("-filter_complex", body.filters.map((f) => f.filter).join(";"));
  // Named as the real toolkit names them: the job id, then the output's number.
  const job = randomUUID();
  const outputs = body.outputs.map((output, index) => {
    const format = output.options.find((o) => o.option === "-f")?.argument;
    const extension = format === "image2" ? "png" : (format ?? "mp4");
    const file = join(made, `${job}_output_${index}.${extension}`);
    args.push(...flags(output.options), file);
    return file;
  });
  await run("ffmpeg", args);
  return outputs.map((file) => ({ file_url: `${FILES}/stand-in/made/${basename(file)}` }));
}

const SITE_PAGE = `<!doctype html><html><head><title>Okafor Ads</title>
<link rel="icon" type="image/svg+xml" href="/stand-in/icon.svg">
<link rel="stylesheet" href="/stand-in/site.css"></head>
<body><h1>Okafor Ads</h1><a href="https://www.tiktok.com/@okaforads">TikTok</a></body></html>`;
const SITE_CSS =
  ":root{--primary:#e4572e;--ink:#111111;--bg:#ffffff} body{font-family:Lato,sans-serif;color:var(--ink);background:var(--bg)} h1{font-family:Oswald}";

/** Sends a file from disk as it is. */
function sendFile(response, file, type, head = {}) {
  response.writeHead(200, { ...head, "Content-Type": type, "Content-Length": statSync(file).size });
  createReadStream(file).pipe(response);
}

/** Sends text made here. */
const sendText = (response, type, text) => {
  response.writeHead(200, { "Content-Type": type });
  response.end(text);
};

/** An upload from the browser: the bucket takes the bytes (and allows the PUT first). */
function takeUpload(request, response) {
  // A part of an upload in parts: its link names the upload and the part.
  const link = new URL(request.url, FILES);
  const part = Number(link.searchParams.get("partNumber"));
  const into = partUploads.get(link.searchParams.get("uploadId"));
  let bytes = 0;
  request.on("data", (chunk) => (bytes += chunk.length));
  request.on("end", () => {
    if (request.method === "PUT" && into && part) into.parts.set(part, bytes);
    response
      .writeHead(200, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, PUT",
        "Access-Control-Allow-Headers": "*",
        // As the bucket's CORS rule must, so the browser can read each part's ETag.
        "Access-Control-Expose-Headers": "ETag",
        ETag: `"part-${part || "whole"}"`,
      })
      .end();
  });
}

/** A file a real toolkit job made, from the folder it made it in. */
function madeFile(request, response) {
  const file = join(made, basename(request.url));
  try {
    sendFile(response, file, TYPES[file.split(".").pop()] ?? "application/octet-stream");
  } catch {
    response.writeHead(404).end();
  }
}

const CAROUSEL_LOOKS = ["headline", "notebook", "magazine", "minimal-dark"];

/** A carousel's files: each slide one of the layout pictures, the PDF and zip a few bytes. */
function carouselFile(request, response) {
  const name = basename(request.url.split("?")[0]);
  const slide = /_slide-(\d+)\.png$/.exec(name);
  if (!slide) {
    return sendText(
      response,
      name.endsWith(".pdf") ? "application/pdf" : "application/zip",
      "stand-in",
    );
  }
  const look = CAROUSEL_LOOKS[(Number(slide[1]) - 1) % CAROUSEL_LOOKS.length];
  const picture = fileURLToPath(
    new URL(`../public/carousel-layouts/${look}.webp`, import.meta.url),
  );
  sendFile(response, picture, "image/webp");
}

/** The clip a name stands for, all of it or the range asked for, so players can seek. */
function serveClip(request, response) {
  const served = clipFor(request.url);
  const size = statSync(served).size;
  const range = /bytes=(\d*)-(\d*)/.exec(request.headers.range ?? "");
  const head = {
    "Content-Type": served.endsWith(".mp4") ? "video/mp4" : "video/webm",
    "Accept-Ranges": "bytes",
    "Access-Control-Allow-Origin": "*",
  };
  if (!range) return sendFile(response, served, head["Content-Type"], head);
  const start = range[1] ? Number(range[1]) : 0;
  const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  // A range past the end of the file is refused, as a bucket does (416), instead of
  // throwing and stopping the stand-in server.
  if (start >= size || start > end) {
    response.writeHead(416, { ...head, "Content-Range": `bytes */${size}` });
    return response.end();
  }
  response.writeHead(206, {
    ...head,
    "Content-Range": `bytes ${start}-${end}/${size}`,
    "Content-Length": end - start + 1,
  });
  createReadStream(served, { start, end }).pipe(response);
}

/** What the file server answers, tried in order: [matches(request), answer]. */
const FILE_ROUTES = [
  [(request) => request.method === "OPTIONS" || request.method === "PUT", takeUpload],
  // A small brand website for the style setup to read: a page and its stylesheet.
  [
    (request) => request.url === "/stand-in/site",
    (_, response) => sendText(response, "text/html; charset=utf-8", SITE_PAGE),
  ],
  [
    (request) => request.url === "/stand-in/site.css",
    (_, response) => sendText(response, "text/css", SITE_CSS),
  ],
  // What the stand-in transcribe "heard", in Whisper's shape, as the toolkit uploads it.
  [
    (request) => request.url.startsWith("/segments-talk.json"),
    (_, response) => sendText(response, "application/json", JSON.stringify(TALK_SEGMENTS)),
  ],
  [
    (request) => request.url.startsWith("/segments.json"),
    (_, response) => sendText(response, "application/json", JSON.stringify(SEGMENTS)),
  ],
  [(request) => request.url.startsWith("/stand-in/made/"), madeFile],
  // Every caption file the bucket is asked for: the same two lines.
  [
    (request) => /\.(srt|vtt|ass)(\?|$)/.test(request.url),
    (_, response) => sendText(response, "text/plain; charset=utf-8", CAPTIONS),
  ],
  [
    (request) => /\.jpg(\?|$)/.test(request.url) && thumbnailOf(request.url),
    (request, response) => sendFile(response, thumbnailOf(request.url), "image/jpeg"),
  ],
  [(request) => request.url.startsWith("/stand-in/carousel/"), carouselFile],
  [
    (request) => request.url.endsWith(".jpg"),
    (_, response) => sendFile(response, still, "image/jpeg"),
  ],
];

// Every name serves the same short clip, and every .jpg the same still of it.
createServer((request, response) => {
  const route = FILE_ROUTES.find(([matches]) => matches(request));
  (route ? route[1] : serveClip)(request, response);
}).listen(FILES_PORT, "127.0.0.1");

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
