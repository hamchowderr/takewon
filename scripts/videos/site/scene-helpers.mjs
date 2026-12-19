import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { footageUrl, OUT, settled } from "./app.mjs";
import { FOOTAGE, SHORT } from "./demo.mjs";

/** Moves the pointer to an element and clicks it, the way a person would. */
export async function press(page, locator, { pause = 700 } = {}) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
  await page.waitForTimeout(250);
  await locator.click();
  await page.waitForTimeout(pause);
}

export async function glide(page, pixels, steps = 20) {
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, pixels / steps);
    await page.waitForTimeout(40);
  }
}

export const open =
  (path) =>
  async (page, { origin }) => {
    await page.goto(origin + path);
    await page.waitForLoadState("networkidle").catch(() => {});
  };

/** Shows a frame from the video player instead of its empty first moment. */
export async function showFrame(page, seconds) {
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

export const CLIP_FOLDER = "/files?path=Finished%2FBrand%20Every%20Clip%2F";
export const CLIP = "Crew interview with logo.mp4";
export const TEASER = "Crew interview teaser.mp4";

/** Opens a file row's menu and picks one action. */
async function rowAction(page, name, action) {
  await page.locator("tr", { hasText: name }).getByRole("button").last().click();
  await page.getByRole("menuitem", { name: action }).click();
  return page.getByRole("dialog");
}

/** Puts the Files scene back as it starts: the clip under its first name, no TikTok folder. */
export async function resetFiles(page, origin) {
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

export const POSTS = ["Crew interview teaser", "Meet Zena Cardman short"];

/** Empties the calendar: no posts, no repeating slots. */
export async function resetCalendar(page, origin) {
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
export async function drag(page, from, to) {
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

export const SCHEDULED = "Carousel From A Video";

/** Opens an automation of the team's by name, with its trigger selected. */
export async function openAutomation(page, origin, name) {
  await page.goto(`${origin}/automations`);
  await settled(page);
  await page.getByRole("link", { name }).first().click();
  await page.waitForURL(/\/automations\/[a-z0-9]{20,}/);
  await settled(page);
  await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
}

/** Puts the scheduled automation back on uploads, switched off, so nothing runs each day. */
export async function unschedule(page, origin) {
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

export const TEMPLATE = "Clips For Social";

/** The team's own automations of one name: their links, and whether each is on. */
export async function automationsNamed(page, origin, name) {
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

/** Links to the Clips For Social runs listed on the Runs page. */
export async function clipRuns(page) {
  await page.locator('main a[href*="/runs/"]').first().waitFor({ timeout: 30_000 });
  return page
    .locator('main a[href*="/runs/"]')
    .evaluateAll((links) =>
      links
        .filter((a) => a.innerText.trim().startsWith("Clips For Social"))
        .map((a) => a.getAttribute("href")),
    );
}

export const NEWS = "Crew-11 news conference";
export const FOLLOW = "Vertical That Follows The Speaker";

export const FAILING = "Clips To Our n8n";

/** Links to the runs of one automation on the open file's Runs tab. */
export async function runsOnFile(page, name) {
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
export const footage = (page, origin) => footageUrl(page, origin, title);
export const carousel = (page, origin) => footageUrl(page, origin, `${title} carousel slides`);

/** The short interview the live run uploads, cut from the footage (setup.mjs downloads it). */
export function shortClip() {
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
export async function runFinishes(page, timeout) {
  await page
    .getByRole("button", { name: /Run again/ })
    .first()
    .waitFor({ timeout });
}

/**
 * A preview shows its own preview-* addresses; the site shows the addresses customers use.
 * Rewrites only the text on screen, on every change, from before the page draws.
 */
export async function liveAddresses(page) {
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
export async function removeAgentMade(page, origin) {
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
export async function removeTeamSteps(page, origin) {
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
  const list = await call("query", "automations/teamSteps:list", args);
  for (const step of list.value ?? []) {
    await call("mutation", "automations/teamSteps:remove", { ...args, stepId: step.stepId });
  }
}

/** Opens the agent on a fresh chat: the panel otherwise reopens the last conversation. */
export async function openAgent(page) {
  await page.evaluate(() => window.localStorage.removeItem("takewon.agent.last-chat"));
  await press(page, page.getByRole("button", { name: "Open the agent" }), { pause: 1500 });
}

/**
 * Types a request to the agent in its side panel and approves each change it asks about,
 * the way a person would. Thinking and working time is marked fast. Ends once the agent has
 * answered and nothing is waiting on a yes.
 */
export async function askAgent(page, request, fast) {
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
export async function readAnswer(page, up) {
  const panel = page.getByRole("button", { name: "Close the agent" });
  const box = await panel.boundingBox();
  if (box) await page.mouse.move(box.x - 200, 360, { steps: 14 });
  await glide(page, -up, 24);
  await page.waitForTimeout(2500);
  await glide(page, up, 36);
  await page.waitForTimeout(2000);
}

export const MOMENTS = "Coaching Session Pack";

const REVIEWED = "Clips For Approval";

/** The Review list's card for a Clips For Approval review still waiting for a decision. */
export const waitingReview = (page) =>
  page
    .locator('a[href^="/review/"]')
    .filter({ hasText: REVIEWED })
    .filter({ hasText: "In review" });

/**
 * Makes sure a review of Clips For Approval is waiting: runs it by hand on the interview when
 * none is, then waits for its clips to reach the Approval step. Approving in a take finishes
 * that run, so each take starts a fresh one.
 */
export async function reviewWaiting(page, origin) {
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
