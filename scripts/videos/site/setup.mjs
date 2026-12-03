// Gets the demo team ready for recording: Northlight Media, with its logo and colour, the
// tours closed, and the footage in its Library. Safe to run again; it only adds what is
// missing.
//
//   APP_URL=… DEMO_EMAIL=… DEMO_PASSWORD=… node scripts/videos/site/setup.mjs
//
// The demo person must already exist and have a confirmed email on that backend (see README).
import { createWriteStream, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

import { chromium } from "@playwright/test";

import { appFrom, footageUrl, LAUNCH, settled, signedInContext, TOUR_PAGES } from "./app.mjs";
import { AUTOMATIONS, FOOTAGE, TEAM } from "./demo.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FOOTAGE_DIR = join(HERE, "out", "footage");

async function download() {
  mkdirSync(FOOTAGE_DIR, { recursive: true });
  for (const clip of FOOTAGE) {
    const file = join(FOOTAGE_DIR, clip.file);
    if (existsSync(file)) continue;
    const response = await fetch(clip.url);
    if (!response.ok) throw new Error(`${clip.url}: ${response.status}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(file));
    console.log(`downloaded ${clip.file}`);
  }
}

const app = appFrom();
await download();
const browser = await chromium.launch(LAUNCH);
const { page } = await signedInContext(browser, app, { viewport: { width: 1152, height: 720 } });

if (/\/onboarding/.test(page.url())) {
  await page.getByPlaceholder("Your company or channel").fill(TEAM.name);
  await page.getByRole("button", { name: "Create team" }).click();
  await page.waitForTimeout(3000);
  for (let i = 0; i < 8 && /\/onboarding/.test(page.url()); i++) {
    await page
      .getByRole("button", { name: /^Skip for now$/ })
      .first()
      .click();
    await page.waitForTimeout(2000);
  }
}

// Opening each page with a tour and closing it marks that tour done for this person.
for (const path of TOUR_PAGES) {
  await page.goto(app.origin + path);
  await settled(page);
  await page.waitForTimeout(1500);
}

await page.goto(`${app.origin}/settings/brand`);
await settled(page);
// The team switcher shows the logo once it is saved; upload it again if that picture is empty.
const logoDrawn = () =>
  page.evaluate(() =>
    [...document.images].some((img) => /northlight-logo/.test(img.src) && img.naturalWidth > 0),
  );
// The old brand form; teams on brand kits set the logo on the Brand page instead.
if (!(await logoDrawn()) && (await page.getByLabel("Upload logo").count())) {
  const clear = page.getByRole("button", { name: "Clear Logo" });
  if (await clear.count()) await clear.click();
  await page.getByLabel("Upload logo").setInputFiles(join(HERE, "demo", "northlight-logo.png"));
  await page
    .getByText(/northlight-logo.*\.png/)
    .first()
    .waitFor({ timeout: 60_000 });
}
if (await page.locator("#brand-color").count()) {
  await page.locator("#brand-color").fill(TEAM.color);
  const save = page.getByRole("button", { name: "Save brand" });
  // Save stays off when nothing changed.
  if (await save.isEnabled()) {
    await save.click();
    await page.getByText("Saved").first().waitFor({ timeout: 20_000 });
  }
}
console.log("brand saved");

await page.goto(`${app.origin}/library`);
await settled(page);
for (const clip of FOOTAGE) {
  const title = clip.file.replace(/\.mp4$/, "");
  // Tiles start with a short ID, like "V2 Meet Zena Cardman", so match the way footageUrl does.
  if (await footageUrl(page, app.origin, title).catch(() => null)) continue;
  await page.getByLabel("Choose files to upload").setInputFiles(join(FOOTAGE_DIR, clip.file));
  await page.getByText(new RegExp(`^(?:[A-Z]\\d+\\s+)?${title}$`)).first().waitFor({ timeout: 300_000 });
  console.log(`uploaded ${clip.file}`);
}

// The kits: add each ready-made automation once, then run it on the footage once.
await page.goto(`${app.origin}/automations`);
await settled(page);
for (const name of AUTOMATIONS) {
  if (await page.getByText(name, { exact: true }).count()) continue;
  await page.goto(`${app.origin}/automations/new`);
  await settled(page);
  await page.getByPlaceholder(/Search/).fill(name.split(" ")[0]);
  await page.locator("button", { hasText: name }).first().click();
  await page.waitForURL(/\/automations\/[a-z0-9]{20,}/, { timeout: 30_000 });
  console.log(`added ${name}`);
  await page.goto(`${app.origin}/automations`);
  await settled(page);
}

await page.goto(await footageUrl(page, app.origin, FOOTAGE[0].file.replace(/\.mp4$/, "")));
await settled(page);
const runs = page
  .locator("section, div")
  .filter({ has: page.getByRole("heading", { name: "Automations on this file" }) });
for (const name of AUTOMATIONS) {
  if (await runs.last().getByText(name).count()) continue;
  await page.getByRole("tab", { name: "Details" }).click();
  await page.getByRole("button", { name: "Pick an automation" }).click();
  await page.getByRole("menuitem", { name }).click();
  await page.getByText(`${name} is running on this file.`).waitFor({ timeout: 30_000 });
  console.log(`running ${name} on the footage`);
  await page.waitForTimeout(2000);
}

await browser.close();
