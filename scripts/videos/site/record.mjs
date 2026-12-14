// Records the takewon.com screen recordings from a deployed build of the app.
//
//   APP_URL=<preview url, with ?_vercel_share=… if it is protected>
//   DEMO_EMAIL=… DEMO_PASSWORD=…   (the demo person on that build's backend; see README)
//   node scripts/videos/site/record.mjs [scene …]
//
// Each scene first runs its `prepare` in an unrecorded browser, to warm the pages and leave
// the team as the scene needs it, then `run` in a recorded one, then `cleanup` if it has one. The recording is cut to start
// where the scene calls ready(), so every file opens on the whole app window, and is encoded
// at 1600x1000 for the site.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

import { chromium } from "@playwright/test";

import { appFrom, LAUNCH, OUT, settled, signedInContext } from "./app.mjs";
import { PODCAST_SCENES } from "./podcast-scenes.mjs";
import { SCENES as APP_SCENES } from "./scenes.mjs";

const SCENES = [...APP_SCENES, ...PODCAST_SCENES];
import { encodeArgs, viewportFor } from "./video.mjs";

const RAW = join(OUT, "raw");
const app = appFrom();

async function record(browser, scene) {
  const { viewport, deviceScaleFactor, size } = viewportFor();
  const shape = { viewport, deviceScaleFactor, reducedMotion: "no-preference" };

  const warm = await signedInContext(browser, app, shape);
  await scene.prepare?.(warm.page, { origin: app.origin });
  await warm.context.close();

  rmSync(RAW, { recursive: true, force: true });
  const { context, page, startedAt } = await signedInContext(browser, app, {
    ...shape,
    recordVideo: { dir: RAW, size },
  });
  let readyAt = 0;
  // A mark starts a second video cut from the same take, such as the Runs card from live-run.
  const marks = {};
  const waits = [];
  await scene.run(page, {
    origin: app.origin,
    ready: async () => {
      await settled(page);
      readyAt = Date.now();
    },
    mark: (name) => {
      marks[name] = Date.now();
    },
    // fast(true) at the start of a long wait and fast(false) at its end play it sped up.
    fast: (on) => {
      if (on) waits.push([Date.now()]);
      else waits.at(-1)?.push(Date.now());
    },
  });
  await page.waitForTimeout(1200);
  await context.close();
  // Undo what the scene changed that would otherwise keep running, such as a schedule.
  if (scene.cleanup) {
    const after = await signedInContext(browser, app, shape);
    await scene.cleanup(after.page, { origin: app.origin });
    await after.context.close();
  }
  if (!readyAt) throw new Error(`${scene.name} never called ready().`);

  const [raw] = readdirSync(RAW).filter((f) => f.endsWith(".webm"));
  const out = join(OUT, `${scene.name}.mp4`);
  const fast = waits
    .filter((wait) => wait.length === 2)
    .map(([start, end]) => [(start - readyAt) / 1000, (end - readyAt) / 1000]);
  execFileSync("ffmpeg", encodeArgs(join(RAW, raw), out, (readyAt - startedAt) / 1000, fast), {
    stdio: "inherit",
  });
  for (const [name, at] of Object.entries(marks)) {
    execFileSync(
      "ffmpeg",
      encodeArgs(join(RAW, raw), join(OUT, `${name}.mp4`), (at - startedAt) / 1000),
      {
        stdio: "inherit",
      },
    );
    console.log(`${name}: cut from ${scene.name}`);
  }
  renameSync(join(RAW, raw), join(OUT, `${scene.name}.webm`));
  console.log(`${scene.name}: ${out}`);
}

const wanted = process.argv.slice(2);
const chosen = wanted.length ? SCENES.filter((s) => wanted.includes(s.name)) : SCENES;
if (wanted.length && chosen.length !== wanted.length) {
  throw new Error(`Unknown scene. Scenes: ${SCENES.map((s) => s.name).join(", ")}`);
}
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch(LAUNCH);
try {
  for (const scene of chosen) await record(browser, scene);
} finally {
  await browser.close();
}
