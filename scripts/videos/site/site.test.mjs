// The site recorder's pure parts: the recording shape, the encode, settings and the scene list.
// Run with `node --test` (part of `pnpm test`).
import { test } from "node:test";
import assert from "node:assert/strict";

import { appFrom, tileMatches } from "./app.mjs";
import { SCENES } from "./scenes.mjs";
import {
  encodeArgs,
  FAST_SECONDS,
  SITE_SIZE,
  timeline,
  videoFilter,
  viewportFor,
} from "./video.mjs";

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
      "agent-builds",
      "editing-ai",
      "ffmpeg-edits",
      "steps",
      "moments",
      "review",
    ],
  );
});

test("plays a wait fast and the rest at normal speed", () => {
  assert.deepEqual(videoFilter(), ["-vf", "scale=1600:1000:flags=lanczos,fps=30,format=yuv420p"]);
  const parts = timeline([[10, 70]]);
  assert.deepEqual(
    parts.map(({ start, end, at }) => [start, end, at]),
    [
      [0, 10, 0],
      [10, 70, 10],
      [70, null, 10 + FAST_SECONDS],
    ],
  );
  // Sixty seconds of waiting last FAST_SECONDS.
  assert.equal(parts[1].speed, 60 / FAST_SECONDS);
  const [flag, graph] = videoFilter([[10, 70]]);
  assert.equal(flag, "-vf");
  assert.match(
    graph,
    /^setpts='\(if\(lt\(T,10\.000\),0\.000\+\(T-0\.000\)\/1\.000,if\(lt\(T,70\.000\)/,
  );
  assert.match(graph, /,scale=1600:1000/);
  assert.ok(!encodeArgs("in.webm", "out.mp4", 1, [[10, 70]]).includes("-filter_complex"));
});
