// The site recorder's pure parts: the recording shape, the encode, settings and the scene list.
// Run with `node --test` (part of `pnpm test`).
import { test } from "node:test";
import assert from "node:assert/strict";

import { appFrom, tileMatches } from "./app.mjs";
import { SCENES } from "./scenes.mjs";
import { encodeArgs, FAST_SECONDS, SITE_SIZE, videoFilter, viewportFor } from "./video.mjs";

test("records the app at its own size and encodes to the site's 1600x1000", () => {
  const { viewport, size } = viewportFor();
  // The browser only scales a recording down, so it must record at the page's size.
  assert.deepEqual(size, viewport);
  assert.deepEqual(SITE_SIZE, { width: 1600, height: 1000 });
  assert.equal(viewport.width / viewport.height, SITE_SIZE.width / SITE_SIZE.height);
});

test("cuts at the ready point and writes a silent H.264 file that starts fast", () => {
  const args = encodeArgs("in.webm", "out.mp4", 2.345);
  assert.equal(args[args.indexOf("-ss") + 1], "2.35");
  assert.ok(args.indexOf("-ss") < args.indexOf("-i"), "seeks before reading, so the cut is quick");
  assert.ok(args.includes("-an"));
  assert.match(args[args.indexOf("-vf") + 1], /^scale=1600:1000/);
  assert.equal(args[args.indexOf("-c:v") + 1], "libx264");
  assert.equal(args[args.indexOf("-movflags") + 1], "+faststart");
  assert.equal(args.at(-1), "out.mp4");
});

test("reads the build address, its share token and the demo sign-in", () => {
  const app = appFrom({
    APP_URL: "https://takewon-abc.vercel.app/?_vercel_share=tok",
    DEMO_EMAIL: "maya@northlight.example",
    DEMO_PASSWORD: "pw",
  });
  assert.deepEqual(app, {
    origin: "https://takewon-abc.vercel.app",
    share: "tok",
    email: "maya@northlight.example",
    password: "pw",
  });
  assert.throws(() => appFrom({ APP_URL: "https://x.dev" }), /Set DEMO_EMAIL/);
});

test("every scene has a unique name and a recorded part", () => {
  const names = SCENES.map((scene) => scene.name);
  assert.equal(new Set(names).size, names.length);
  for (const scene of SCENES) {
    assert.match(scene.name, /^[a-z-]+$/);
    assert.equal(typeof scene.run, "function");
  }
});

test("finds a Library tile by its title, with or without the short ID in front", () => {
  assert.ok(tileMatches("Meet Zena Cardman\nVideo", "Meet Zena Cardman"));
  assert.ok(
    tileMatches(
      "F2 Meet Zena Cardman carousel slides\nMade by Carousel From A Video",
      "Meet Zena Cardman carousel slides",
    ),
  );
  // The video's own title must not pick its carousel, and the other way round.
  assert.ok(!tileMatches("F2 Meet Zena Cardman carousel slides", "Meet Zena Cardman"));
  assert.ok(!tileMatches("V2 Meet Zena Cardman", "Meet Zena Cardman carousel slides"));
});

test("records the carousel kit beside effects and thumbnails", () => {
  assert.deepEqual(
    SCENES.map((scene) => scene.name),
    [
      "live-run",
      "recently-made",
      "mcp",
      "brand",
      "library",
      "files",
      "calendar",
      "schedule",
      "templates",
      "follow",
      "editors",
      "alerts",
      "effects",
      "thumbnails",
      "carousels",
    ],
  );
});

test("plays a wait fast and the rest at normal speed", () => {
  assert.equal(videoFilter()[0], "-vf");
  const [flag, graph, map, out] = videoFilter([[10, 70]]);
  assert.equal(flag, "-filter_complex");
  assert.deepEqual([map, out], ["-map", "[v]"]);
  assert.match(graph, /trim=start=0:end=10,setpts=\(PTS-STARTPTS\)\/1\.000\[p0\]/);
  // Sixty seconds of waiting last FAST_SECONDS.
  assert.match(
    graph,
    new RegExp(
      `trim=start=10:end=70,setpts=\\(PTS-STARTPTS\\)/${(60 / FAST_SECONDS).toFixed(3).replace(".", "\\.")}\\[p1\\]`,
    ),
  );
  assert.match(graph, /trim=start=70,setpts/);
  assert.match(graph, /concat=n=3:v=1:a=0,scale=1600:1000/);
  assert.ok(encodeArgs("in.webm", "out.mp4", 1, [[10, 70]]).includes("-filter_complex"));
});
