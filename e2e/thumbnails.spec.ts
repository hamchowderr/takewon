import { expect, test } from "./test";
import { makeFromTemplate } from "./templates";

// The thumbnail kit in a real browser against a real backend: the ready-made Branded
// Thumbnails automation runs Make Thumbnails on a video from its page, and the video's page
// shows the thumbnails it made a version to a row, apart from everything else made from it.
// The (stand-in) toolkit answers with real renders of its layouts (e2e/fixtures/thumbnails).

const stamp = Date.now().toString(36);
const TOOLKIT = "http://127.0.0.1:8767";
const SHOTS = process.env.SCREENSHOTS_DIR;

test("Make Thumbnails runs on a video and its thumbnails show on the video's page", async ({
  page,
}) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Noor Haddad");
  await page.locator("#email").fill(`noor.thumbs.${stamp}@example.test`);
  await page.locator("#password").fill("thumbnails-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Haddad Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  // The ready-made, under the automations that carry on from another one.
  await page.goto("/automations/new");
  await page.getByRole("button", { name: /^After another automation 11$/ }).click();
  await page.getByRole("button", { name: /Branded Thumbnails For Finished Videos/ }).click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  await expect(page.getByText("Make Thumbnails").first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/automation.png` });

  await page.goto("/library");
  await page.getByLabel("Choose files to upload").setInputFiles("e2e/fixtures/clip.webm");
  await expect(page.getByLabel(/^Open V\d+ clip$/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Open V1 clip" }).click();
  await page.getByRole("button", { name: "Run an automation" }).click();
  await page.getByRole("menuitem", { name: "Branded Thumbnails For Finished Videos" }).click();

  // Three versions for YouTube, each its own row, kept apart from other made files.
  const tab = page.getByRole("tab", { name: "Thumbnails" });
  await expect(tab).toBeVisible({ timeout: 60_000 });
  await tab.click();
  const shown = page.getByRole("region", { name: "Thumbnails" });
  await expect(shown.getByRole("heading", { name: "Version 3" })).toBeVisible({ timeout: 30_000 });
  await expect(shown.getByRole("heading")).toHaveText(["Version 1", "Version 2", "Version 3"]);
  for (const version of [1, 2, 3]) {
    const open = shown.getByRole("link", {
      name: `Open the YouTube thumbnail, version ${version}`,
    });
    await expect(open.locator("img")).toBeVisible();
    // The picture really loaded, at the shape YouTube shows it.
    await expect
      .poll(() =>
        open
          .locator("img")
          .evaluate((img: HTMLImageElement) => img.naturalWidth / img.naturalHeight),
      )
      .toBeCloseTo(16 / 9, 1);
  }
  await expect(page.getByRole("tab", { name: /^Made from this/ })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/file-page-thumbnails.png` });

  // On a phone the thumbnails still fit across.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.scrollingElement!.scrollWidth > innerWidth + 1),
    "the page scrolls sideways on a phone",
  ).toBe(false);
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/file-page-thumbnails-phone.png`, fullPage: true });
});
