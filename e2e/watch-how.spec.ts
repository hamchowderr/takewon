import { existsSync } from "node:fs";
import path from "node:path";

import { expect, type Page, test } from "@playwright/test";

// Watch How, in a real browser: the page's video opens in a player in the middle of the
// screen over a dimmed page, as large as the window allows at 16:9, its controls under the
// picture, the page underneath
// does not move, the page's other videos sit beside it, and Escape closes it. On a phone it
// fits the screen with nothing scrolling sideways. SHOTS=dir saves screenshots of each.

const stamp = Date.now().toString(36);
const SHOTS = process.env.SHOTS;
const CLIP = path.join(__dirname, "fixtures", "clip.webm");
/** A folder of the real explainers (<slug>.mp4) to show in the screenshots instead. */
const REAL = process.env.WATCH_VIDEOS;

const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

async function setUpTeam(page: Page) {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Amy Santiago");
  await page.locator("#email").fill(`amy.${stamp}@example.test`);
  await page.locator("#password").fill("watch-how-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Santiago Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
}

test("Watch How plays the page's video in a centred player over the page", async ({ page }) => {
  test.setTimeout(180_000);
  // The explainers live on the website; a short clip stands in for them here.
  await page.route("https://takewon.com/watch/**", (route) => {
    const real = REAL && path.join(REAL, path.basename(new URL(route.request().url()).pathname));
    return real && existsSync(real)
      ? route.fulfill({ path: real, contentType: "video/mp4" })
      : route.fulfill({ path: CLIP, contentType: "video/webm" });
  });
  await setUpTeam(page);

  await page.goto("/runs");
  // The page is hidden from screen readers while the dialog is open, so find it by its frame.
  const heading = page.locator("[data-page-body]");
  await expect(heading).toBeVisible();
  const before = await heading.boundingBox();

  await page.getByRole("button", { name: "Watch How" }).click();
  const dialog = page.getByRole("dialog", { name: "When Something Fails" });
  await expect(dialog).toBeVisible();
  // Its controls sit under the picture, never over the captions drawn into its bottom.
  await expect(dialog.locator("media-control-bar")).toBeVisible();
  await expect(dialog.locator("media-play-button")).toBeVisible();
  const picture = (await dialog.locator("media-controller").boundingBox())!;
  const controls = (await dialog.locator("media-control-bar").boundingBox())!;
  expect(controls.y).toBeGreaterThanOrEqual(picture.y + picture.height - 1);
  // The controls work the video: pause stops it.
  await dialog.locator("media-play-button").click();
  await expect
    .poll(() => dialog.locator("video[slot=media]").evaluate((v: HTMLVideoElement) => v.paused))
    .toBe(true);
  await dialog.locator("media-play-button").click();
  await shot(page, "Watch How Desktop");

  // In the middle of the screen, inside it, and the page underneath has not moved.
  const viewport = page.viewportSize()!;
  const box = (await dialog.boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(2);
  expect(Math.abs(box.y + box.height / 2 - viewport.height / 2)).toBeLessThan(2);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  expect(await heading.boundingBox()).toEqual(before);

  // The player is large and 16:9.
  const player = (await dialog.locator("media-controller").boundingBox())!;
  expect(player.width).toBeGreaterThan(780);
  expect(player.width / player.height).toBeCloseTo(16 / 9, 1);
  await expect(dialog.locator("video[slot=media]")).toHaveAttribute(
    "src",
    "https://takewon.com/watch/12-when-something-fails.mp4",
  );

  // The page's other video is beside it; picking it plays it.
  const list = dialog.getByRole("navigation", { name: "Videos for this page" });
  const rail = (await list.boundingBox())!;
  expect(rail.x).toBeGreaterThan(player.x + player.width);
  await list.getByRole("button", { name: /A Backup Plan When A Step Fails/ }).click();
  const second = page.getByRole("dialog", { name: "A Backup Plan When A Step Fails" });
  await expect(second).toBeVisible();
  await expect(second.locator("video[slot=media]")).toHaveAttribute(
    "src",
    "https://takewon.com/watch/13-a-backup-plan-when-a-step-fails.mp4",
  );
  await shot(page, "Watch How Second Video");

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("video")).toHaveCount(0);

  // A page with one video: no list, the player takes the width.
  await page.goto("/calendar");
  // The calendar's tour starts on a first visit; close it first.
  const tour = page.locator("[data-tour-card]");
  await tour.getByRole("button", { name: "Close the tour" }).click();
  await expect(tour).toHaveCount(0);
  await page.getByRole("button", { name: "Watch How" }).click();
  await page.getByRole("menuitem", { name: "Play The Video" }).click();
  const one = page.getByRole("dialog", { name: "Your Calendar" });
  await expect(one).toBeVisible();
  await expect(one.getByRole("navigation", { name: "Videos for this page" })).toHaveCount(0);
  await shot(page, "Watch How One Video");
  await one.getByRole("button", { name: "Close the video" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // On a phone it fits the screen, the list goes under the video, nothing scrolls sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/runs");
  await page.getByRole("button", { name: "Watch How" }).click();
  const phone = page.getByRole("dialog", { name: "When Something Fails" });
  await expect(phone).toBeVisible();
  const phoneBox = (await phone.boundingBox())!;
  expect(phoneBox.x).toBeGreaterThanOrEqual(0);
  expect(phoneBox.x + phoneBox.width).toBeLessThanOrEqual(390);
  const phonePlayer = (await phone.locator("media-controller").boundingBox())!;
  const phoneRail = (await phone
    .getByRole("navigation", { name: "Videos for this page" })
    .boundingBox())!;
  expect(phoneRail.y).toBeGreaterThan(phonePlayer.y + phonePlayer.height);
  expect(await phone.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  // The controls stay big enough to tap: icons are not squeezed by the bar on a narrow screen.
  for (const control of ["media-play-button", "media-mute-button", "media-fullscreen-button"]) {
    const icon = await phone
      .locator(control)
      .evaluate((el) =>
        Math.max(
          ...[...el.shadowRoot!.querySelectorAll("svg")].map(
            (svg) => svg.getBoundingClientRect().width,
          ),
        ),
      );
    expect(icon, control).toBeGreaterThanOrEqual(20);
  }
  await shot(page, "Watch How Phone");
});
