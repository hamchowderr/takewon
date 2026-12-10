// Gets the demo team ready for recording: Northlight Media, with its logo and colour, the
// tours closed, and the footage in its Library. Safe to run again; it only adds what is
// missing.
//
//   APP_URL=… DEMO_EMAIL=… DEMO_PASSWORD=… node scripts/videos/site/setup.mjs
//
// The demo person must already exist and have a confirmed email on that backend (see README).
import { execFileSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

import { chromium } from "@playwright/test";

import { appFrom, footageUrl, LAUNCH, settled, signedInContext, TOUR_PAGES } from "./app.mjs";
import { AUTOMATIONS, FOOTAGE, IMPORTS, TEAM } from "./demo.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FOOTAGE_DIR = join(HERE, "out", "footage");

async function download() {
  mkdirSync(FOOTAGE_DIR, { recursive: true });
  for (const clip of FOOTAGE) {
    const file = join(FOOTAGE_DIR, clip.file);
    if (existsSync(file)) continue;
    if (clip.from !== undefined) {
      // Only a part of a long recording: ffmpeg reads just that stretch over the network.
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-y",
        "-ss",
        String(clip.from),
        "-t",
        String(clip.seconds),
        "-i",
        clip.url,
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        file,
      ]);
      console.log(`downloaded part of ${clip.file}`);
      continue;
    }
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
  // Onboarding has a step per setting; the brand is set on the Brand page below instead.
  for (let i = 0; i < 12 && /\/onboarding/.test(page.url()); i++) {
    await page
      .getByText(/^Skip for now$/)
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

// The demo person's time zone, so calendar and schedule times read as Pacific.
await page.goto(`${app.origin}/settings/account`);
await settled(page);
const zone = page.locator("#profile-time-zone");
await zone.waitFor({ timeout: 30_000 });
if (!/Los Angeles/.test(await zone.innerText())) {
  await zone.click();
  await page.getByPlaceholder("Search cities").fill("Los Angeles");
  await page
    .getByRole("option", { name: /Los Angeles/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Save Work Details" }).click();
  await page.waitForTimeout(2000);
}

// The team's brand kit: its logo and main colour, on the Brand page.
await page.goto(`${app.origin}/brand`);
await settled(page);
await page.getByText(TEAM.name).last().click();
await page.waitForURL(/\/brand\/team/, { timeout: 30_000 });
await settled(page);
// The logo is read from the repo's own copy, so it needs no upload (a preview's file store
// takes uploads only from the live app's address).
const logoField = page.locator("#kit-logos-full");
await page.getByRole("button", { name: "Save brand kit" }).waitFor({ timeout: 30_000 });
// Once a logo is saved the kit shows the picture in place of the address box.
if (!(await page.locator('main img[src*="northlight-logo"]').count()))
  await logoField.fill(TEAM.logoUrl);
const primary = page.locator("#kit-colors-primary");
if ((await primary.inputValue()).toUpperCase() !== TEAM.color) await primary.fill(TEAM.color);
const saveKit = page.getByRole("button", { name: "Save brand kit" });
// Save stays off when nothing changed.
if (await saveKit.isEnabled()) {
  await saveKit.click();
  await page.getByText(/Saved/).first().waitFor({ timeout: 20_000 });
}
console.log("brand saved");

await page.goto(`${app.origin}/library`);
await settled(page);
for (const clip of FOOTAGE) {
  const title = clip.file.replace(/\.mp4$/, "");
  // Tiles start with a short ID, like "V2 Meet Zena Cardman", so match the way footageUrl does.
  if (await footageUrl(page, app.origin, title).catch(() => null)) continue;
  await page.getByLabel("Choose files to upload").setInputFiles(join(FOOTAGE_DIR, clip.file));
  await page
    .getByText(new RegExp(`^(?:[A-Z]\\d+\\s+)?${title}$`))
    .first()
    .waitFor({ timeout: 300_000 });
  console.log(`uploaded ${clip.file}`);
}

// The team's automations: add each ready-made once and switch on the ones that start on
// uploads. Template cards on an empty Automations page carry the same names, so only links
// to the team's own automations count.
const own = async () => {
  await page.goto(`${app.origin}/automations`);
  await settled(page);
  return page
    .locator('a[href^="/automations/"]')
    .evaluateAll((all) =>
      all
        .filter((a) => /^\/automations\/[a-z0-9]{20,}/.test(a.getAttribute("href") ?? ""))
        .map((a) => [a.getAttribute("href"), a.innerText]),
    );
};
for (const { name, on, follows, drop } of AUTOMATIONS) {
  const found = (await own()).find(([, text]) => text.split("\n").some((l) => l.trim() === name));
  if (found) {
    // Already there.
  } else if (follows) {
    // Offered under "Goes well with what you have" once the automation it follows exists;
    // Build it links the two.
    await page.goto(`${app.origin}/automations`);
    await settled(page);
    await page
      .getByText(name, { exact: true })
      .last()
      .locator('xpath=following::button[normalize-space()="Build it"][1]')
      .click({ timeout: 30_000 });
    await page.waitForURL(/\/automations\/[a-z0-9]{20,}/, { timeout: 30_000 });
    console.log(`built ${name}`);
  } else {
    await page.goto(`${app.origin}/automations/new`);
    await settled(page);
    await page.getByPlaceholder(/Search/).fill(name);
    await page.locator("button", { hasText: name }).first().click();
    await page.waitForURL(/\/automations\/[a-z0-9]{20,}/, { timeout: 30_000 });
    console.log(`added ${name}`);
  }
  // Steps the demo team can't use (a card step needs a card template it doesn't have) are
  // taken out on the canvas, since an automation with an unready step can't be switched on.
  for (const step of drop ?? []) {
    await page.goto(`${app.origin}/automations`);
    await settled(page);
    await page.getByText(name, { exact: true }).first().click();
    await settled(page);
    const node = page.locator(".react-flow__node", { hasText: step });
    if (!(await node.count())) continue;
    await node.click();
    await page.waitForTimeout(800);
    await page
      .getByRole("button", { name: /delete|remove/i })
      .last()
      .click();
    await page.waitForTimeout(1500);
    await page.keyboard.press("Escape");
    console.log(`took ${step} out of ${name}`);
  }
  // Switch it on from its row in the list, where the switch is the automation's own.
  if (on) {
    await page.goto(`${app.origin}/automations`);
    await settled(page);
    const toggle = page
      .getByText(name, { exact: true })
      .first()
      .locator('xpath=following::*[@role="switch"][1]');
    if ((await toggle.getAttribute("aria-checked")) !== "true") {
      await toggle.click();
      await page.waitForTimeout(2000);
      console.log(`switched on ${name}`);
    }
  }
}

for (const { name, file } of IMPORTS) {
  if ((await own()).some(([, text]) => text.split("\n").some((l) => l.trim() === name))) continue;
  await page.getByLabel("Automation file to import").setInputFiles(join(HERE, "demo", file));
  await page.waitForURL(/\/automations\/[a-z0-9]{20,}/, { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(2000);
  console.log(`imported ${name}`);
}

// Kits run once on their footage, so their results are there to show. Each file's Runs tab
// lists every automation that has run on it.
for (const { name, footage } of AUTOMATIONS.filter((a) => a.kit)) {
  const title = footage ?? FOOTAGE[0].file.replace(/\.mp4$/, "");
  await page.goto(await footageUrl(page, app.origin, title));
  await settled(page);
  await page.getByRole("tab", { name: "Runs" }).click();
  await page.waitForTimeout(1500);
  if ((await page.getByRole("tabpanel").innerText()).includes(name)) continue;
  await page.getByRole("button", { name: "Run an automation" }).click();
  await page.getByRole("menuitem", { name }).click();
  await page
    .getByText(new RegExp(`${name}.*(running|started)`, "i"))
    .first()
    .waitFor({ timeout: 30_000 });
  console.log(`running ${name} on ${title}`);
  await page.waitForTimeout(2000);
}

await browser.close();
