// The stand-in file server: the bucket's files, uploads, a small brand website and what
// the real jobs made, with clips served in ranges so players can seek.
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CAPTIONS,
  clipFor,
  FILES,
  FILES_PORT,
  made,
  partUploads,
  SEGMENTS,
  still,
  TALK_SEGMENTS,
  thumbnailOf,
  TYPES,
} from "./stand-in-media.mjs";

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
