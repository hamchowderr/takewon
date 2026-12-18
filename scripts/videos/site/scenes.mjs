// What each site recording shows. A scene opens its first page, calls ready() once that page
// is drawn (the file starts there, on the whole window), then moves through the app at a
// pace a viewer can follow. `prepare` runs first, unrecorded, to load the same pages.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { footageUrl, OUT, settled } from "./app.mjs";
import { FOOTAGE, SHORT, TEAM } from "./demo.mjs";

/** Moves the pointer to an element and clicks it, the way a person would. */
async function press(page, locator, { pause = 700 } = {}) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
  await page.waitForTimeout(250);
  await locator.click();
  await page.waitForTimeout(pause);
}

async function glide(page, pixels, steps = 20) {
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, pixels / steps);
    await page.waitForTimeout(40);
  }
}

const open =
  (path) =>
  async (page, { origin }) => {
    await page.goto(origin + path);
    await page.waitForLoadState("networkidle").catch(() => {});
  };

/** Shows a frame from the video player instead of its empty first moment. */
async function showFrame(page, seconds) {
  // The player loads nothing until it is played, so load it and seek before the recording starts.
  await page.locator("video").first().waitFor({ timeout: 30_000 });
  await page.evaluate((at) => {
    const video = document.querySelector("video");
    if (!video) return;
    video.preload = "auto";
    video.load();
    video.currentTime = at;
  }, seconds);
  await page
    .waitForFunction(
      () => {
        const video = document.querySelector("video");
        return video !== null && video.readyState >= 2 && !video.seeking;
      },
      null,
      { timeout: 20_000, polling: 250 },
    )
    .catch(() => {});
}

const CLIP_FOLDER = "/files?path=Finished%2FBrand%20Every%20Clip%2F";
const CLIP = "Crew interview with logo.mp4";
const TEASER = "Crew interview teaser.mp4";

/** Opens a file row's menu and picks one action. */
async function rowAction(page, name, action) {
  await page.locator("tr", { hasText: name }).getByRole("button").last().click();
  await page.getByRole("menuitem", { name: action }).click();
  return page.getByRole("dialog");
}

/** Puts the Files scene back as it starts: the clip under its first name, no TikTok folder. */
async function resetFiles(page, origin) {
  const at = async (path) => {
    await page.goto(origin + path);
    await settled(page);
    await page.waitForTimeout(1500);
  };
  await at(CLIP_FOLDER);
  if (await page.locator("tr", { hasText: "TikTok" }).count()) {
    await at(`${CLIP_FOLDER}TikTok%2F`);
    if (await page.locator("tr", { hasText: TEASER }).count()) {
      const move = await rowAction(page, TEASER, "Move to…");
      await move.getByRole("button", { name: "Brand Every Clip" }).click();
      await move.getByRole("button", { name: /^Move to/ }).click();
      await move.waitFor({ state: "hidden" });
    }
    await at(CLIP_FOLDER);
    const del = await rowAction(page, "TikTok", "Delete");
    await del.getByRole("button", { name: "Delete", exact: true }).click();
    await del.waitFor({ state: "hidden" });
    await at(CLIP_FOLDER);
  }
  if (await page.locator("tr", { hasText: TEASER }).count()) {
    const rename = await rowAction(page, TEASER, "Rename");
    await rename.locator("input").fill(CLIP);
    await rename.getByRole("button", { name: "Rename", exact: true }).click();
    await rename.waitFor({ state: "hidden" });
  }
}

const POSTS = ["Crew interview teaser", "Meet Zena Cardman short"];

/** Empties the calendar: no posts, no repeating slots. */
async function resetCalendar(page, origin) {
  await page.goto(`${origin}/calendar`);
  await settled(page);
  await page.waitForTimeout(2000);
  const posts = page.locator('[data-entry="post"]');
  while (await posts.count()) {
    const before = await posts.count();
    await posts.first().click();
    await page.locator("main").getByRole("button", { name: "Remove", exact: true }).click();
    await page.waitForFunction(
      (n) => document.querySelectorAll('[data-entry="post"]').length < n,
      before,
      { timeout: 15_000 },
    );
  }
  await page.getByRole("button", { name: "Repeating Slots" }).click();
  await page.getByRole("button", { name: "Add Slot" }).waitFor();
  await page.waitForTimeout(800);
  const slots = page.getByRole("button", { name: /^Remove .* at / });
  while (await slots.count()) {
    const before = await slots.count();
    await slots.first().click();
    await page.waitForFunction(
      (n) => [...document.querySelectorAll("button[aria-label^='Remove ']")].length < n,
      before,
      { timeout: 15_000 },
    );
  }
}

/** Drags with the pointer, so the recording shows the post travel. */
async function drag(page, from, to) {
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  if (!a || !b) throw new Error("Nothing to drag.");
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2, { steps: 18 });
  await page.waitForTimeout(300);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 30 });
  await page.waitForTimeout(300);
  await page.mouse.up();
}

const SCHEDULED = "Carousel From A Video";

/** Opens an automation of the team's by name, with its trigger selected. */
async function openAutomation(page, origin, name) {
  await page.goto(`${origin}/automations`);
  await settled(page);
  await page.getByRole("link", { name }).first().click();
  await page.waitForURL(/\/automations\/[a-z0-9]{20,}/);
  await settled(page);
  await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
}

/** Puts the scheduled automation back on uploads, switched off, so nothing runs each day. */
async function unschedule(page, origin) {
  await openAutomation(page, origin, SCHEDULED);
  // Switched off first: while it is on, a change is a draft that needs publishing.
  const power = page.locator("main").getByRole("switch").first();
  if ((await power.getAttribute("aria-checked")) === "true") {
    await power.click();
    await page.waitForFunction(
      (el) => el.getAttribute("aria-checked") === "false",
      await power.elementHandle(),
      { timeout: 15_000 },
    );
  }
  await page.locator(".react-flow__node").first().click();
  if (/Schedule/.test(await page.locator("#trigger-kind").innerText())) {
    await page.locator("#trigger-kind").click();
    await page.getByRole("option", { name: /^New upload/ }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("button", { name: "Saved" }).waitFor({ timeout: 20_000 });
  }
}

/** Deletes one automation from its row on the Automations page. */
export async function deleteAutomation(page, origin, href) {
  await page.goto(`${origin}/automations`);
  await settled(page);
  const link = page.locator(`a[href="${href}"]`).first();
  await link.waitFor({ timeout: 30_000 });
  const row = page
    .locator("li, tr, div")
    .filter({ has: page.locator(`a[href="${href}"]`) })
    .filter({ has: page.getByRole("button", { name: /^More for / }) })
    .last();
  await row.getByRole("button", { name: /^More for / }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const confirm = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  if (await confirm.count()) await confirm.getByRole("button", { name: /^Delete/ }).click();
  await page.locator(`a[href="${href}"]`).first().waitFor({ state: "detached", timeout: 20_000 });
}

const TEMPLATE = "Clips For Social";
let madeFromTemplate = "";

/** The team's own automations of one name: their links, and whether each is on. */
async function automationsNamed(page, origin, name) {
  await page.goto(`${origin}/automations`);
  await settled(page);
  await page.locator('a[href^="/automations/"]').first().waitFor({ timeout: 30_000 });
  return page.locator('a[href^="/automations/"]').evaluateAll(
    (links, wanted) =>
      links
        .filter((a) => /^\/automations\/[a-z0-9]{20,}$/.test(a.getAttribute("href") ?? ""))
        .filter((a) => a.innerText.split("\n")[0].trim() === wanted)
        .map((a) => {
          const row = a.closest("li, tr") ?? a.parentElement?.parentElement;
          const power = row?.querySelector('[role="switch"]');
          return {
            href: a.getAttribute("href"),
            on: power?.getAttribute("aria-checked") === "true",
          };
        }),
    name,
  );
}

/** Leaves one Clips For Social, the demo's own, which is on. */
async function removeTemplateCopies(page, origin) {
  const copies = (await automationsNamed(page, origin, TEMPLATE)).filter((each) => !each.on);
  const all = await automationsNamed(page, origin, TEMPLATE);
  for (const { href } of all.length > 1 ? copies : []) await deleteAutomation(page, origin, href);
  if (madeFromTemplate) {
    const still = await automationsNamed(page, origin, TEMPLATE);
    if (still.some((each) => each.href === madeFromTemplate))
      await deleteAutomation(page, origin, madeFromTemplate);
  }
}

let earlierRuns = [];

/** Links to the Clips For Social runs listed on the Runs page. */
async function clipRuns(page) {
  await page.locator('main a[href*="/runs/"]').first().waitFor({ timeout: 30_000 });
  return page
    .locator('main a[href*="/runs/"]')
    .evaluateAll((links) =>
      links
        .filter((a) => a.innerText.trim().startsWith("Clips For Social"))
        .map((a) => a.getAttribute("href")),
    );
}

const NEWS = "Crew-11 news conference";
const FOLLOW = "Vertical That Follows The Speaker";
let earlierFollows = [];

const FAILING = "Clips To Our n8n";
let earlierFailing = [];

/** Links to the runs of one automation on the open file's Runs tab. */
async function runsOnFile(page, name) {
  await page.getByRole("tab", { name: "Runs" }).click();
  const panel = page.getByRole("tabpanel");
  await panel.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1200);
  return panel
    .locator('a[href*="/runs/"]')
    .evaluateAll(
      (links, wanted) =>
        links
          .filter((a) => a.innerText.trim().startsWith(wanted))
          .map((a) => a.getAttribute("href")),
      name,
    );
}

const title = FOOTAGE[0].file.replace(/\.mp4$/, "");
const footage = (page, origin) => footageUrl(page, origin, title);
const carousel = (page, origin) => footageUrl(page, origin, `${title} carousel slides`);

/** The short interview the live run uploads, cut from the footage (setup.mjs downloads it). */
function shortClip() {
  const dir = join(OUT, "footage");
  const file = join(dir, SHORT.file);
  if (!existsSync(file)) {
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-y",
      "-ss",
      String(SHORT.from),
      "-t",
      String(SHORT.seconds),
      "-i",
      join(dir, FOOTAGE[0].file),
      "-c:v",
      "libx264",
      "-crf",
      "20",
      "-c:a",
      "aac",
      "-movflags",
      "+faststart",
      file,
    ]);
  }
  return file;
}

/** Waits until the open run has finished: its Stop run button gives way to Run again. */
async function runFinishes(page, timeout) {
  await page
    .getByRole("button", { name: /Run again/ })
    .first()
    .waitFor({ timeout });
}

/**
 * A preview shows its own preview-* addresses; the site shows the addresses customers use.
 * Rewrites only the text on screen, on every change, from before the page draws.
 */
async function liveAddresses(page) {
  await page.addInitScript(() => {
    const swap = (text) => text.replace(/preview-(mcp|api)\.takewon\.com/g, "$1.takewon.com");
    const fix = (root) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.nodeValue?.includes("preview-")) n.nodeValue = swap(n.nodeValue);
      }
      for (const el of root.querySelectorAll?.("input, textarea") ?? []) {
        if (el.value.includes("preview-")) el.value = swap(el.value);
      }
    };
    new MutationObserver(() => fix(document.body)).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
}

/** The demo team's own automations. Anything else on the team was made by an agent take. */
const KEEP = [
  "Clips To Our n8n",
  "Vertical That Follows The Speaker",
  "Brand Every Clip",
  "Clips For Social",
  "Branded Thumbnails For Finished Videos",
  "Carousel From A Video",
  "Coaching Session Pack",
  "Clips For Approval",
];

/** Deletes the automations an agent take made, so each take starts from the same list. */
async function removeAgentMade(page, origin) {
  await page.goto(`${origin}/automations`);
  await settled(page);
  await page.locator('a[href^="/automations/"]').first().waitFor({ timeout: 30_000 });
  const made = await page.locator('a[href^="/automations/"]').evaluateAll(
    (links, keep) =>
      links
        .filter((a) => /^\/automations\/[a-z0-9]{20,}$/.test(a.getAttribute("href") ?? ""))
        .filter((a) => !keep.includes(a.innerText.split("\n")[0].trim()))
        .map((a) => a.getAttribute("href")),
    KEEP,
  );
  for (const href of made) await deleteAutomation(page, origin, href);
}

/** Deletes the team's own steps a take saved, through the demo person's own session. */
async function removeTeamSteps(page, origin) {
  await page.goto(`${origin}/steps`);
  await settled(page);
  const left = await page.evaluate(async () => {
    const { token } = await fetch("/api/auth/convex/token").then((r) => r.json());
    const org = await fetch("/api/auth/organization/get-full-organization").then((r) => r.json());
    const convex = document.querySelector("meta[name=convex-url]")?.content;
    return { token, organizationId: org.id, convex };
  });
  const url = left.convex ?? process.env.CONVEX_URL ?? "https://preview-api.takewon.com";
  const call = (kind, path, args) =>
    fetch(`${url}/api/${kind}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${left.token}` },
      body: JSON.stringify({ path, args, format: "json" }),
    }).then((r) => r.json());
  const args = { organizationId: left.organizationId };
  const list = await call("query", "teamSteps:list", args);
  for (const step of list.value ?? []) {
    await call("mutation", "teamSteps:remove", { ...args, stepId: step.stepId });
  }
}

/** Opens the agent on a fresh chat: the panel otherwise reopens the last conversation. */
async function openAgent(page) {
  await page.evaluate(() => window.localStorage.removeItem("takewon.agent.last-chat"));
  await press(page, page.getByRole("button", { name: "Open the agent" }), { pause: 1500 });
}

/**
 * Types a request to the agent in its side panel and approves each change it asks about,
 * the way a person would. Thinking and working time is marked fast. Ends once the agent has
 * answered and nothing is waiting on a yes.
 */
async function askAgent(page, request, fast) {
  const box = page.getByPlaceholder(/^Describe (an automation|a change to this automation)$/);
  await press(page, box, { pause: 400 });
  await page.keyboard.type(request, { delay: 28 });
  await page.waitForTimeout(700);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1500);
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  const stop = page.getByRole("button", { name: /stop/i });
  const question = page.getByText("Question", { exact: true }).last();
  fast(true);
  let idle = 0;
  const until = Date.now() + 600_000;
  while (idle < 4 && Date.now() < until) {
    await page.waitForTimeout(500);
    if (await approve.isVisible().catch(() => false)) {
      fast(false);
      await page.waitForTimeout(1200);
      await press(page, approve, { pause: 900 });
      fast(true);
      idle = 0;
    } else if (await question.isVisible().catch(() => false)) {
      // A question with choices: the first is picked, as the request already says what it wants.
      fast(false);
      await page.waitForTimeout(1500);
      const card = question.locator("xpath=ancestor::*[.//button][1]");
      await press(page, card.getByRole("button").first(), { pause: 900 });
      // A question that takes several answers waits for its Send.
      const send = card.getByRole("button", { name: /^Send/ });
      if (await send.isEnabled().catch(() => false)) await press(page, send, { pause: 900 });
      fast(true);
      idle = 0;
    } else if (await stop.isVisible().catch(() => false)) idle = 0;
    else idle++;
  }
  fast(false);
  if (Date.now() >= until) throw new Error("The agent never finished.");
}

/** Glides the agent panel back up so its answer is read from the top, then down again. */
async function readAnswer(page, up) {
  const panel = page.getByRole("button", { name: "Close the agent" });
  const box = await panel.boundingBox();
  if (box) await page.mouse.move(box.x - 200, 360, { steps: 14 });
  await glide(page, -up, 24);
  await page.waitForTimeout(2500);
  await glide(page, up, 36);
  await page.waitForTimeout(2000);
}

const MOMENTS = "Coaching Session Pack";
let earlierMoments = [];

const REVIEWED = "Clips For Approval";

/** The Review list's card for a Clips For Approval review still waiting for a decision. */
const waitingReview = (page) =>
  page
    .locator('a[href^="/review/"]')
    .filter({ hasText: REVIEWED })
    .filter({ hasText: "In review" });

/**
 * Makes sure a review of Clips For Approval is waiting: runs it by hand on the interview when
 * none is, then waits for its clips to reach the Approval step. Approving in a take finishes
 * that run, so each take starts a fresh one.
 */
async function reviewWaiting(page, origin) {
  const card = waitingReview(page);
  await page.goto(`${origin}/review`);
  await settled(page);
  if (await card.count()) return;
  await page.goto(await footage(page, origin));
  await settled(page);
  await page.getByRole("button", { name: "Run an automation" }).click();
  await page.getByRole("menuitem", { name: REVIEWED }).click();
  const until = Date.now() + 900_000;
  while (Date.now() < until) {
    await page.waitForTimeout(15_000);
    await page.goto(`${origin}/review`);
    await settled(page);
    if (await card.count()) return;
  }
  throw new Error("No review of Clips For Approval came in.");
}

export const SCENES = [
  {
    // Hero, "It Runs by Itself": a new upload starts Clips For Social, and each step lights
    // up as it finishes, with nobody at the desk.
    name: "live-run",
    prepare: async (page, { origin }) => {
      shortClip();
      await open("/library")(page, { origin });
      await open("/runs")(page, { origin });
      earlierRuns = await clipRuns(page);
    },
    async run(page, { origin, ready, mark }) {
      const clip = shortClip();
      await page.goto(`${origin}/library`);
      const count = page.getByText(/^\d+ files$/).first();
      await count.waitFor({ timeout: 30_000 });
      const before = parseInt(await count.innerText(), 10);
      await ready();
      await page.mouse.move(700, 300);
      await page.waitForTimeout(1000);
      // The pointer goes to Upload; the file goes straight into the page's file input, since a
      // recording can't show the computer's own file picker anyway.
      const upload = page.getByRole("button", { name: "Upload", exact: true }).first();
      const box = await upload.boundingBox();
      if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
      await page.waitForTimeout(600);
      await page.getByLabel("Choose files to upload").setInputFiles(clip);
      // Repeat uploads are named "Crew interview (2)" and so on, so the count tells it arrived.
      await page
        .getByText(`${before + 1} files`)
        .first()
        .waitFor({ timeout: 300_000 });
      await page.waitForTimeout(1500);
      await press(page, page.getByRole("link", { name: "Runs", exact: true }).first(), {
        pause: 400,
      });
      await settled(page);
      // This upload's run: the newest Clips For Social run that was not there before.
      let fresh = "";
      for (let i = 0; i < 120 && !fresh; i++) {
        fresh = (await clipRuns(page)).find((href) => !earlierRuns.includes(href)) ?? "";
        if (!fresh) await page.waitForTimeout(1000);
      }
      if (!fresh) throw new Error("The upload's Clips For Social run never showed on Runs.");
      await page.waitForTimeout(600);
      await press(page, page.locator(`a[href="${fresh}"]`).first(), { pause: 0 });
      await page.getByText("What happened").first().waitFor({ timeout: 30_000 });
      // The Runs card starts here, on the run as it works.
      mark("runs");
      await page.waitForTimeout(1200);
      await runFinishes(page, 600_000);
      await page.waitForTimeout(2500);
    },
  },
  {
    // Hero, "Recently Made": every file the automations made, grouped by the run that made it.
    // Plays the newest captioned clip, opens what was made along the way, points at its run.
    name: "recently-made",
    prepare: open("/library"),
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/library`);
      await ready();
      await page.mouse.move(640, 300);
      await page.waitForTimeout(1200);
      await press(page, page.getByRole("tab", { name: "Recently Made" }), { pause: 1200 });
      await settled(page);
      const video = page.locator("video").first();
      await video.waitFor({ timeout: 30_000 });
      await press(page, video, { pause: 4500 });
      const seeRun = page.getByText("See the run").first();
      const box = await seeRun.boundingBox();
      if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
      await page.waitForTimeout(1500);
      await press(page, page.getByText(/^Made along the way/).first(), { pause: 1200 });
      await glide(page, 320);
      await page.waitForTimeout(2000);
    },
  },
  {
    // Feature card "MCP": the server address and the steps for each AI app.
    name: "mcp",
    prepare: open("/settings/integrations/mcp"),
    async run(page, { origin, ready }) {
      await liveAddresses(page);
      await page.goto(`${origin}/settings/integrations/mcp`);
      await page.getByRole("tab", { name: "Claude", exact: true }).waitFor({ timeout: 30_000 });
      await ready();
      await page.mouse.move(700, 320);
      await page.waitForTimeout(1500);
      for (const app of ["ChatGPT", "Cursor", "Claude Code", "n8n", "Other Apps"]) {
        await press(page, page.getByRole("tab", { name: app, exact: true }), { pause: 1700 });
      }
      await press(page, page.getByRole("tab", { name: "Claude", exact: true }), { pause: 1500 });
      await glide(page, 300);
      await page.waitForTimeout(1500);
    },
  },
  {
    // Feature card "Brand": the team's brand kit is set once, then an Add a logo step
    // shows the logo is handled for it.
    name: "brand",
    prepare: async (page, { origin }) => {
      await open("/brand")(page, { origin });
      await open("/automations")(page, { origin });
    },
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/brand`);
      await ready();
      await page.mouse.move(600, 300);
      await page.waitForTimeout(1200);
      await press(page, page.getByText(TEAM.name).last(), { pause: 1500 });
      await settled(page);
      await glide(page, 500, 30);
      await page.waitForTimeout(1200);
      await glide(page, 500, 30);
      await page.waitForTimeout(1500);
      await press(page, page.getByRole("link", { name: "Automations", exact: true }).first(), {
        pause: 800,
      });
      await settled(page);
      await press(page, page.getByText("Brand Every Clip", { exact: true }).first(), {
        pause: 1500,
      });
      await settled(page);
      await press(page, page.locator(".react-flow__node", { hasText: "Add a logo" }), {
        pause: 2500,
      });
      await glide(page, 200);
      await page.waitForTimeout(2000);
    },
  },
  {
    // Feature card "Library": what was said is searchable; the result opens the video at that
    // moment, then it gets five stars and two tags.
    name: "library",
    prepare: open("/library"),
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/library`);
      await ready();
      const search = page.getByPlaceholder(/Search what was said/);
      await press(page, search, { pause: 300 });
      await search.pressSequentially("oceanography", { delay: 90 });
      await page.waitForTimeout(2500);
      await press(page, page.locator('a[href*="?q=oceanography"]').first(), { pause: 2500 });
      await settled(page);
      await page.waitForTimeout(1500);
      await press(page, page.getByRole("tab", { name: "Details" }), { pause: 1000 });
      await press(page, page.getByRole("radio", { name: "5 stars" }), { pause: 1000 });
      const tag = page.getByPlaceholder("Add a tag and press Enter");
      for (const word of ["crew", "science"]) {
        await press(page, tag, { pause: 200 });
        await tag.pressSequentially(word, { delay: 90 });
        await tag.press("Enter");
        await page.waitForTimeout(900);
      }
      await page.waitForTimeout(1800);
    },
  },
  {
    // Feature card "Files": a TikTok folder is made beside the finished clips, a captioned
    // clip is renamed and moved into it.
    name: "files",
    async prepare(page, { origin }) {
      await resetFiles(page, origin);
    },
    async run(page, { origin, ready }) {
      await page.goto(origin + CLIP_FOLDER);
      await settled(page);
      await page.locator("tr", { hasText: CLIP }).waitFor({ timeout: 30_000 });
      await ready();
      await page.waitForTimeout(1200);
      await press(page, page.getByRole("button", { name: "New folder" }), { pause: 800 });
      const name = page.getByRole("dialog").locator("input");
      await name.pressSequentially("TikTok", { delay: 110 });
      await press(page, page.getByRole("button", { name: "Create folder" }), { pause: 600 });
      await page.locator("tr", { hasText: "TikTok" }).waitFor({ timeout: 20_000 });
      await page.waitForTimeout(1000);
      const row = page.locator("tr", { hasText: CLIP });
      await press(page, row.getByRole("button").last(), { pause: 600 });
      await press(page, page.getByRole("menuitem", { name: "Rename" }), { pause: 700 });
      const rename = page.getByRole("dialog").locator("input");
      await rename.press("ControlOrMeta+a");
      // The extension stays as it is; only the name is typed.
      await rename.pressSequentially(TEASER.replace(/\.mp4$/, ""), { delay: 70 });
      await press(
        page,
        page.getByRole("dialog").getByRole("button", { name: "Rename", exact: true }),
        {
          pause: 1800,
        },
      );
      const teaser = page.locator("tr", { hasText: TEASER });
      await press(page, teaser.getByRole("button").last(), { pause: 600 });
      await press(page, page.getByRole("menuitem", { name: "Move to…" }), { pause: 900 });
      const move = page.getByRole("dialog");
      await move.getByRole("button", { name: "TikTok" }).waitFor({ timeout: 20_000 });
      await page.waitForTimeout(700);
      await press(page, move.getByRole("button", { name: "TikTok" }), { pause: 1000 });
      await press(page, move.getByRole("button", { name: /^Move to TikTok/ }), { pause: 600 });
      await page.locator("tr", { hasText: TEASER }).waitFor({ state: "detached", timeout: 20_000 });
      await page.waitForTimeout(900);
      const folder = page.locator("tr", { hasText: "TikTok" }).getByText("TikTok");
      const box = await folder.boundingBox();
      if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
      await page.waitForTimeout(300);
      await folder.dblclick();
      await page.locator("tr", { hasText: TEASER }).waitFor({ timeout: 20_000 });
      await page.waitForTimeout(2500);
    },
  },
  {
    // Feature card "Calendar": a repeating Monday slot for Instagram is added, two posts are
    // queued into the next free slots, one is dragged to Wednesday, and the week view opens.
    name: "calendar",
    async prepare(page, { origin }) {
      await resetCalendar(page, origin);
    },
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/calendar`);
      await settled(page);
      await page.getByRole("button", { name: "Repeating Slots" }).waitFor({ timeout: 30_000 });
      await ready();
      await page.waitForTimeout(1200);
      await press(page, page.getByRole("button", { name: "Repeating Slots" }), { pause: 1200 });
      await press(page, page.getByRole("button", { name: "Add Slot" }), { pause: 1800 });
      await press(page, page.getByRole("button", { name: "Not Scheduled" }), { pause: 900 });
      for (const name of POSTS) {
        await press(page, page.getByRole("button", { name: "Add Post" }), { pause: 800 });
        const field = page.getByPlaceholder("Episode 12 teaser");
        await press(page, field, { pause: 200 });
        await field.pressSequentially(name, { delay: 60 });
        await press(page, page.locator("main").getByRole("button", { name: "Add Post" }).last(), {
          pause: 600,
        });
        await page.locator('[data-entry="post"]', { hasText: name }).waitFor({ timeout: 15_000 });
        await page.waitForTimeout(1000);
        await press(page, page.locator("main").getByRole("button", { name: "Back" }), {
          pause: 700,
        });
      }
      // Move the second post from its Monday to the Wednesday of the same week.
      const post = page.locator('[data-entry="post"]', { hasText: POSTS[1] });
      const day = await post.evaluate((e) => e.closest("[data-day]").getAttribute("data-day"));
      const wednesday = new Date(`${day}T12:00:00Z`);
      wednesday.setUTCDate(wednesday.getUTCDate() + 2);
      const target = page.locator(`[data-day="${wednesday.toISOString().slice(0, 10)}"]`);
      await drag(page, post, target);
      await target.locator('[data-entry="post"]').waitFor({ timeout: 15_000 });
      await page.waitForTimeout(1500);
      await press(page, page.getByRole("button", { name: "Week", exact: true }), { pause: 1200 });
      await press(page, page.getByRole("button", { name: /next/i }).first(), { pause: 2500 });
    },
  },
  {
    // Feature card "Schedule": an automation's trigger becomes a Schedule, every day at 09:00
    // Los Angeles time, and it is switched on. Cleanup puts it back afterwards.
    name: "schedule",
    async prepare(page, { origin }) {
      await unschedule(page, origin);
    },
    async run(page, { origin, ready }) {
      await openAutomation(page, origin, SCHEDULED);
      await ready();
      await page.waitForTimeout(1200);
      await press(page, page.locator(".react-flow__node").first(), { pause: 1000 });
      await press(page, page.locator("#trigger-kind"), { pause: 900 });
      await press(page, page.getByRole("option", { name: /^Schedule/ }), { pause: 1200 });
      await press(page, page.getByRole("radio", { name: "Every day" }), { pause: 1800 });
      await press(page, page.getByRole("button", { name: "Save", exact: true }), { pause: 600 });
      await page.getByRole("button", { name: "Saved" }).waitFor({ timeout: 20_000 });
      await page.waitForTimeout(800);
      await press(page, page.locator("main").getByRole("switch").first(), { pause: 2500 });
    },
    async cleanup(page, { origin }) {
      await unschedule(page, origin);
    },
  },
  {
    // Feature card "Templates": New automation, pick Clips For Social, choose TikTok in the clips
    // step and switch it on. Cleanup deletes the copy so uploads are not clipped twice.
    name: "templates",
    async prepare(page, { origin }) {
      await removeTemplateCopies(page, origin);
      await page.goto(`${origin}/automations/new`);
      await settled(page);
    },
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/automations`);
      await settled(page);
      await ready();
      await page.waitForTimeout(1000);
      await press(page, page.getByRole("link", { name: "New automation" }).first(), { pause: 600 });
      await settled(page);
      await page.getByText(TEMPLATE, { exact: true }).first().waitFor({ timeout: 30_000 });
      await page.waitForTimeout(1200);
      await glide(page, 160);
      await page.waitForTimeout(600);
      await press(page, page.getByText(TEMPLATE, { exact: true }).first(), { pause: 600 });
      await page.waitForURL(/\/automations\/[a-z0-9]{20,}/, { timeout: 30_000 });
      madeFromTemplate = new URL(page.url()).pathname;
      const step = page.locator(".react-flow__node", { hasText: "Clips for a platform" });
      await step.waitFor({ timeout: 30_000 });
      await page.waitForTimeout(1200);
      await press(page, step, { pause: 1000 });
      await press(page, page.getByRole("radio", { name: /^TikTok/ }), { pause: 1200 });
      await press(page, page.getByRole("button", { name: "Save", exact: true }), { pause: 600 });
      await page.getByRole("button", { name: "Saved" }).waitFor({ timeout: 20_000 });
      await press(page, page.locator("main").getByRole("switch").first(), { pause: 2500 });
    },
    async cleanup(page, { origin }) {
      await removeTemplateCopies(page, origin);
    },
  },
  {
    // Feature card "Follow the speaker": the news conference is run through Vertical That
    // Follows The Speaker, and the vertical clip it made plays, keeping the speaker in frame.
    name: "follow",
    async prepare(page, { origin }) {
      await page.goto(await footageUrl(page, origin, NEWS));
      await settled(page);
      earlierFollows = await runsOnFile(page, FOLLOW);
    },
    async run(page, { origin, ready }) {
      await page.goto(await footageUrl(page, origin, NEWS));
      await settled(page);
      await showFrame(page, 3);
      await ready();
      await page.waitForTimeout(1500);
      await press(page, page.getByRole("button", { name: "Run an automation" }), { pause: 700 });
      await press(page, page.getByRole("menuitem", { name: FOLLOW }), { pause: 1500 });
      let fresh = "";
      for (let i = 0; i < 30 && !fresh; i++) {
        fresh =
          (await runsOnFile(page, FOLLOW)).find((href) => !earlierFollows.includes(href)) ?? "";
        if (!fresh) await page.waitForTimeout(1000);
      }
      if (!fresh) throw new Error("The follow-the-speaker run never showed on the Runs tab.");
      await press(page, page.locator(`a[href="${fresh}"]`).first(), { pause: 0 });
      await page.getByText("What happened").first().waitFor({ timeout: 30_000 });
      await runFinishes(page, 300_000);
      await page.waitForTimeout(1500);
      await glide(page, 420);
      await page.waitForTimeout(800);
      const made = page.locator("main button", { has: page.locator("video") }).first();
      await press(page, made, { pause: 1500 });
      await page.evaluate(() => {
        const video = [...document.querySelectorAll("video")].pop();
        if (video) {
          // From where Zena Cardman answers, so the frame is seen following her.
          video.muted = true;
          video.currentTime = 12;
          void video.play();
        }
      });
      await page.waitForTimeout(9000);
    },
  },
  {
    // Feature card "Editors": a finished Clips For Social run opens in an editing app: the
    // timeline for Premiere Pro and DaVinci Resolve, one for Final Cut Pro, and the clips.
    name: "editors",
    prepare: open("/runs"),
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/runs`);
      await settled(page);
      // The newest Clips For Social run, finished by now.
      const done = page.locator('main a[href*="/runs/"]', { hasText: "Clips For Social" });
      await done.first().waitFor({ timeout: 30_000 });
      await ready();
      await page.waitForTimeout(1000);
      await press(page, done.first(), { pause: 600 });
      await page.getByRole("button", { name: "Open in editor" }).waitFor({ timeout: 30_000 });
      await settled(page);
      await page.waitForTimeout(1500);
      await press(page, page.getByRole("button", { name: "Open in editor" }), { pause: 1500 });
      const dialog = page.getByRole("dialog");
      for (const row of ["Clips For Social.xml", "Clips For Social.fcpxml", "Finished clips"]) {
        const line = dialog.getByText(row).first();
        const box = await line.boundingBox();
        if (box)
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 16 });
        await page.waitForTimeout(1400);
      }
      const all = dialog.getByRole("button", { name: "Download everything" });
      const box = await all.boundingBox();
      if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 16 });
      await page.waitForTimeout(2200);
    },
  },
  {
    // Feature card "Alerts": a run sends its captioned clip to the team's n8n, which is down.
    // The post is tried again and again (sped up), the run fails, and the Inbox says why.
    name: "alerts",
    async prepare(page, { origin }) {
      await page.goto(await footageUrl(page, origin, NEWS));
      await settled(page);
      earlierFailing = await runsOnFile(page, FAILING);
      // Earlier takes' failures are marked seen, so this one shows as new.
      await page.goto(`${origin}/inbox`);
      await settled(page);
      const seen = page.getByRole("button", { name: "Mark all as seen" });
      if (await seen.isEnabled().catch(() => false)) await seen.click();
      await page.waitForTimeout(1500);
    },
    async run(page, { origin, ready, fast }) {
      await page.goto(await footageUrl(page, origin, NEWS));
      await settled(page);
      await showFrame(page, 3);
      await ready();
      await page.waitForTimeout(1200);
      await press(page, page.getByRole("button", { name: "Run an automation" }), { pause: 700 });
      await press(page, page.getByRole("menuitem", { name: FAILING }), { pause: 1500 });
      let fresh = "";
      for (let i = 0; i < 30 && !fresh; i++) {
        fresh =
          (await runsOnFile(page, FAILING)).find((href) => !earlierFailing.includes(href)) ?? "";
        if (!fresh) await page.waitForTimeout(1000);
      }
      if (!fresh) throw new Error("The run never showed on the file's Runs tab.");
      await press(page, page.locator(`a[href="${fresh}"]`).first(), { pause: 0 });
      await page.getByText("What happened").first().waitFor({ timeout: 30_000 });
      await page.waitForTimeout(2500);
      // The clip is cut and captioned, then the post to n8n keeps failing for minutes.
      fast(true);
      await page.getByText("Failed").first().waitFor({ timeout: 1_200_000 });
      fast(false);
      await page.waitForTimeout(1500);
      await glide(page, 360);
      await page.waitForTimeout(2500);
      await press(page, page.getByRole("link", { name: /^Inbox/ }).first(), { pause: 600 });
      await settled(page);
      await page.waitForTimeout(3500);
    },
  },
  {
    // Effects: one library of motion graphics, transitions, captions, looks, sounds,
    // edit styles and kits, Takewon's own beside the team's.
    name: "effects",
    prepare: open("/effects"),
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/effects`);
      await ready();
      await page.mouse.move(700, 420);
      await page.waitForTimeout(1500);
      for (const tab of ["Transitions", "Captions", "Looks", "Edit Styles", "Kits"]) {
        await press(page, page.getByRole("tab", { name: new RegExp(`^${tab}`) }), { pause: 1600 });
      }
      await glide(page, 360);
      await page.waitForTimeout(1500);
    },
  },
  {
    // Thumbnail kit: branded thumbnail choices made from the video, a row per platform.
    name: "thumbnails",
    prepare: async (page, { origin }) => {
      await page.goto(await footage(page, origin));
    },
    async run(page, { origin, ready }) {
      await page.goto(await footage(page, origin));
      await showFrame(page, 70);
      await ready();
      await page.mouse.move(820, 300);
      await page.waitForTimeout(1200);
      await press(page, page.getByRole("tab", { name: "Thumbnails" }), { pause: 2200 });
      await glide(page, 420);
      await page.waitForTimeout(1800);
    },
  },
  {
    // Carousel kit: slides written from the video in the team's colours, swiped through,
    // with every slide and the PDF ready to download.
    name: "carousels",
    prepare: async (page, { origin }) => {
      await page.goto(await carousel(page, origin));
    },
    async run(page, { origin, ready }) {
      await page.goto(await carousel(page, origin));
      await page.getByRole("region", { name: "Carousel" }).waitFor({ timeout: 30_000 });
      // Start once every slide picture is drawn, not on the empty frame before it loads.
      await page.waitForFunction(
        () => {
          const imgs = [...document.querySelectorAll('[aria-label="Carousel"] img')];
          return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0);
        },
        null,
        { timeout: 30_000, polling: 250 },
      );
      await page.waitForTimeout(500);
      await ready();
      await page.mouse.move(500, 420);
      await page.waitForTimeout(1500);
      const next = page.getByRole("button", { name: "Next slide" });
      for (let i = 0; i < 4; i++) await press(page, next, { pause: 1300 });
      await glide(page, 300);
      await page.waitForTimeout(600);
      await page.mouse.move(470, 640, { steps: 18 });
      await page.waitForTimeout(1800);
    },
  },
  {
    // Hero "Or Build Your Own": a job is described to the agent, it builds the automation from
    // plain steps (each change approved), tries it on an upload and says how it went.
    name: "agent-builds",
    async prepare(page, { origin }) {
      await removeAgentMade(page, origin);
    },
    async run(page, { origin, ready, fast }) {
      await page.goto(`${origin}/automations`);
      await settled(page);
      await ready();
      await page.waitForTimeout(1500);
      await openAgent(page);
      await askAgent(
        page,
        "When an interview is uploaded, cut clips for TikTok, caption them and put our logo on them. Test it on Meet Zena Cardman.",
        fast,
      );
      await readAnswer(page, 500);
      const open = page.getByRole("link", { name: /^Open the automation/ }).last();
      if (await open.isVisible().catch(() => false)) {
        await press(page, open, { pause: 0 });
        await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
        await page.waitForTimeout(3500);
      }
    },
    async cleanup(page, { origin }) {
      await removeAgentMade(page, origin);
    },
  },
  {
    // Editing With AI use case page: the edit is described once in chat, the agent builds it
    // as plain steps and tests it on the talk to camera. The automation is kept, so it runs on
    // every new upload and its outputs show on the page.
    name: "editing-ai",
    async run(page, { origin, ready, fast }) {
      await page.goto(`${origin}/automations`);
      await settled(page);
      await ready();
      await page.waitForTimeout(1500);
      await openAgent(page);
      await askAgent(
        page,
        "Every time I upload a talk to camera, take out the long pauses, make one set of vertical clips that follow me, captioned in our brand, for TikTok, Instagram Reels and YouTube Shorts alike. Test it on Claude Event Interview.",
        fast,
      );
      await readAnswer(page, 500);
      const open = page.getByRole("link", { name: /^Open the automation/ }).last();
      if (await open.isVisible().catch(() => false)) {
        await press(page, open, { pause: 0 });
        await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
        await page.waitForTimeout(3500);
      }
    },
  },
  {
    // Editing With AI use case page: edits asked for in plain words. The agent writes each one
    // as an FFmpeg step, tries it on the talk to camera and saves it for the team, then puts one
    // in an automation that runs on every new upload. The steps and automation are kept.
    name: "ffmpeg-edits",
    async prepare(page, { origin }) {
      await removeTeamSteps(page, origin);
    },
    async run(page, { origin, ready, fast }) {
      await page.goto(`${origin}/steps`);
      await settled(page);
      await ready();
      await page.waitForTimeout(1500);
      await openAgent(page);
      const asks = [
        "Keep only 0:49 to 0:59 of Claude Event Interview, in 1080p. Save it for the team as a step.",
        "Now mirror that 10-second clip left to right and make it black and white. Save that as a step too.",
        "Speed that 10-second clip up to 1.5 times, the sound too. Save it as a step.",
        "Crop that 10-second clip to a square around the middle and put Build in public across the top in green. Save it as a step.",
        "No, I don't want the text green. I want it red. Save that one too.",
        "Make an automation that runs on every new upload: keep the first 30 seconds, then mirror it and make it black and white.",
      ];
      for (const ask of asks) {
        await askAgent(page, ask, fast);
        await readAnswer(page, 300);
      }
      const open = page.getByRole("link", { name: /^Open / }).last();
      if (await open.isVisible().catch(() => false)) {
        await press(page, open, { pause: 0 });
        await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
        await page.waitForTimeout(3500);
      }
    },
  },
  {
    // Feature card "Steps": the agent writes a step the team does not have, tries it on an
    // upload, saves it for the team and puts it in an automation.
    name: "steps",
    async prepare(page, { origin }) {
      await removeAgentMade(page, origin);
      await removeTeamSteps(page, origin);
      await page.goto(`${origin}/steps`);
      await settled(page);
    },
    async run(page, { origin, ready, fast }) {
      await page.goto(`${origin}/steps`);
      await settled(page);
      await ready();
      await page.waitForTimeout(1500);
      await glide(page, 300);
      await page.waitForTimeout(800);
      await openAgent(page);
      // Two requests: a step saved in one turn is only offered to automations from the next.
      await askAgent(
        page,
        "Write a new step for us: a thin frame in our brand colour, #FF6F61, around the whole video. Try it on Crew interview, then save it for the team.",
        fast,
      );
      await readAnswer(page, 400);
      await askAgent(
        page,
        "Now make an automation I run by hand that captions a video, then adds that frame.",
        fast,
      );
      await readAnswer(page, 300);
      const open = page.getByRole("link", { name: /^Open / }).last();
      if (await open.isVisible().catch(() => false)) {
        await press(page, open, { pause: 0 });
        await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
        await page.waitForTimeout(3500);
      }
    },
    async cleanup(page, { origin }) {
      await removeAgentMade(page, origin);
      await removeTeamSteps(page, origin);
    },
  },
  {
    // Feature card "Best moments": Coaching Session Pack runs on the 3-minute interview and
    // comes back with chapters, show notes and captioned clips of the best moments.
    name: "moments",
    async prepare(page, { origin }) {
      await page.goto(`${origin}/automations`);
      await settled(page);
      await page.locator('a[href^="/automations/"]').first().waitFor({ timeout: 30_000 });
      const has = await page.getByText(MOMENTS, { exact: true }).count();
      if (!has) {
        await page.goto(`${origin}/automations/new`);
        await settled(page);
        await page.getByText(MOMENTS, { exact: true }).first().click();
        await page.waitForURL(/\/automations\/[a-z0-9]{20,}/, { timeout: 30_000 });
        await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
      }
      await page.goto(await footage(page, origin));
      await settled(page);
      earlierMoments = await runsOnFile(page, MOMENTS);
    },
    async run(page, { origin, ready, fast }) {
      await page.goto(await footage(page, origin));
      await settled(page);
      await showFrame(page, 3);
      await ready();
      await page.waitForTimeout(1500);
      await press(page, page.getByRole("button", { name: "Run an automation" }), { pause: 700 });
      await press(page, page.getByRole("menuitem", { name: MOMENTS }), { pause: 1500 });
      let fresh = "";
      for (let i = 0; i < 30 && !fresh; i++) {
        fresh =
          (await runsOnFile(page, MOMENTS)).find((href) => !earlierMoments.includes(href)) ?? "";
        if (!fresh) await page.waitForTimeout(1000);
      }
      if (!fresh) throw new Error("The Coaching Session Pack run never showed on the Runs tab.");
      await press(page, page.locator(`a[href="${fresh}"]`).first(), { pause: 0 });
      await page.getByText("What happened").first().waitFor({ timeout: 30_000 });
      await page.waitForTimeout(2500);
      fast(true);
      await runFinishes(page, 900_000);
      fast(false);
      await page.waitForTimeout(2000);
      for (let i = 0; i < 4; i++) {
        await glide(page, 380, 30);
        await page.waitForTimeout(1800);
      }
    },
  },
  {
    // Hero tab "Review" and feature card "Approve before anything goes out": a review of the
    // clips an automation made, a comment pinned to the paused moment, then Approve.
    name: "review",
    async prepare(page, { origin }) {
      await reviewWaiting(page, origin);
    },
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/review`);
      await settled(page);
      await ready();
      await page.waitForTimeout(2000);
      // The room's three columns need the width: with the sidebar open it scrolls sideways
      // at this size (dash-m18k). It folds on camera, so the video opens on the team logo.
      await press(page, page.getByRole("button", { name: "Toggle Sidebar" }), { pause: 1000 });
      await press(page, waitingReview(page).first(), { pause: 0 });
      await page.getByRole("button", { name: "Approve" }).waitFor({ timeout: 30_000 });
      await page.waitForTimeout(2500);
      // The second clip opens on a captioned frame.
      await press(page, page.getByText(/clip 2 captioned/).first(), { pause: 1500 });
      const play = page.getByRole("button", { name: "Play" });
      await press(page, play, { pause: 0 });
      await page.waitForTimeout(4500);
      await press(page, page.getByRole("button", { name: "Pause" }), { pause: 1200 });
      await press(page, page.getByPlaceholder("Leave a comment…"), { pause: 300 });
      await page.keyboard.type("Move the captions up a little here so they clear the desk.", {
        delay: 35,
      });
      await page.waitForTimeout(800);
      await press(page, page.getByRole("button", { name: "Send comment" }), { pause: 2500 });
      await press(page, page.getByRole("button", { name: "Approve" }), { pause: 1500 });
      const confirm = page.getByRole("alertdialog").getByRole("button", { name: /Approve/ });
      if (await confirm.isVisible().catch(() => false)) await press(page, confirm, { pause: 0 });
      await page.waitForTimeout(3500);
    },
  },
];
