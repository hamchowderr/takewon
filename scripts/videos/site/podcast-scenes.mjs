// The recordings for takewon.com/use-cases/podcasts, made on a real podcast episode: the
// "What's Appening" episode 8 cut (4:00, two people on a remote call) in the demo team's
// Library. Its owner agreed to it being shown on the site. Upload it with setup.mjs's
// footage steps first, named "Whats Appening Ep 8", and set an intro, outro and music track
// on the team's Brand page (Podcast Package stops without them).
import { footageUrl, settled } from "./app.mjs";

export const EPISODE = "Whats Appening Ep 8";
const APPROVAL = "Clips For Approval";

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

const waitingReview = (page) =>
  page
    .locator('a[href^="/review/"]')
    .filter({ hasText: APPROVAL })
    .filter({ hasText: "In review" });

/** A review of the episode's clips waiting for a decision; starts one when none is. */
async function reviewWaiting(page, origin) {
  await page.goto(`${origin}/review`);
  await settled(page);
  // a review card names its automation, not the upload; the waiting one comes from the episode run
  if (await waitingReview(page).count()) return;
  await page.goto(await footageUrl(page, origin, EPISODE));
  await settled(page);
  await page.getByRole("button", { name: "Run an automation" }).click();
  await page.getByRole("menuitem", { name: APPROVAL }).click();
  const until = Date.now() + 900_000;
  while (Date.now() < until) {
    await page.waitForTimeout(15_000);
    await page.goto(`${origin}/review`);
    await settled(page);
    if (await waitingReview(page).count()) return;
  }
  throw new Error("No review of the episode's clips came in.");
}

export const PODCAST_SCENES = [
  {
    // Podcast page, "How it runs": Podcast Package on the episode, each step lighting up as
    // it finishes, then the finished episode with its intro, outro and music.
    name: "podcast-run",
    async run(page, { origin, ready, fast }) {
      await page.goto(await footageUrl(page, origin, EPISODE));
      await settled(page);
      await ready();
      await page.waitForTimeout(1200);
      await press(page, page.getByRole("button", { name: "Run an automation" }), { pause: 900 });
      await press(page, page.getByRole("menuitem", { name: "Podcast Package" }), { pause: 700 });
      await press(page, page.getByRole("button", { name: "Open the run" }), { pause: 0 });
      await page.getByText("What happened").first().waitFor({ timeout: 30_000 });
      await page.waitForTimeout(2500);
      fast(true);
      await page
        .getByRole("button", { name: /Run again/ })
        .first()
        .waitFor({ timeout: 600_000 });
      fast(false);
      await page.waitForTimeout(2000);
      await glide(page, 520);
      await page.waitForTimeout(3000);
    },
  },
  {
    // Podcast page, "Your back catalogue": what was said in the episode is searchable, and the
    // result opens the episode at that moment.
    name: "podcast-library",
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/library`);
      await ready();
      const search = page.getByPlaceholder(/Search what was said/);
      await press(page, search, { pause: 300 });
      await search.pressSequentially("APIs", { delay: 110 });
      await page.waitForTimeout(2500);
      // The episode itself, not a clip made from it: its result is named exactly like it.
      const results = page.locator('a[href*="?q=APIs"]');
      const texts = await results.evaluateAll((all) => all.map((a) => a.innerText));
      const at = texts.findIndex((t) => t.split("\n").some((line) => line.trim() === EPISODE));
      await press(page, results.nth(Math.max(0, at)), { pause: 2500 });
      await settled(page);
      await page.waitForTimeout(1500);
      // A line of the transcript plays the episode from that moment.
      const line = page.getByRole("tabpanel").getByText(/APIs/).first();
      if (await line.count()) await press(page, line, { pause: 0 });
      await page.waitForTimeout(7000);
    },
  },
  {
    // Podcast page, "Your editor or client checks first": the episode's clips wait in Review,
    // a comment goes on the paused moment, then Approve.
    name: "podcast-review",
    async prepare(page, { origin }) {
      await reviewWaiting(page, origin);
    },
    async run(page, { origin, ready }) {
      await page.goto(`${origin}/review`);
      await settled(page);
      await ready();
      await page.waitForTimeout(2000);
      await press(page, page.getByRole("button", { name: "Toggle Sidebar" }), { pause: 1000 });
      await press(page, waitingReview(page).first(), { pause: 0 });
      await page.getByRole("button", { name: "Approve" }).waitFor({ timeout: 30_000 });
      await page.waitForTimeout(2500);
      const play = page.getByRole("button", { name: "Play" });
      await press(page, play, { pause: 0 });
      await page.waitForTimeout(5000);
      await press(page, page.getByRole("button", { name: "Pause" }), { pause: 1200 });
      await press(page, page.getByPlaceholder("Leave a comment…"), { pause: 300 });
      await page.keyboard.type('Open right on "the AI actually helped", it\'s a stronger start.', {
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
