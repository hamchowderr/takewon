import type { Page } from "@playwright/test";

import { expect, test } from "./test";

// A video from a pasted link, in a real browser against a real backend: the stand-in
// toolkit "downloads" it into the team's folder and it shows in the Library under its title.
// A site that wants a sign-in says so on Jobs, in plain words; with cookies added in Site
// Sign-Ins, which opens right from that job, Try again brings the same link in.

const TOOLKIT = "http://127.0.0.1:8767";
const stamp = Date.now().toString(36);
if (process.env.RECORD_VIDEO === "1") {
  test.use({
    video: { mode: "on", size: { width: 1440, height: 900 } },
    launchOptions: { slowMo: 250 },
  });
}

/** Once the Library has files, Upload opens every way in; its Link tile takes the link. */
async function pasteInDialog(page: Page, url: string) {
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Bring Files In" });
  await dialog.getByRole("button", { name: "Link", exact: true }).click();
  await dialog.getByLabel("Paste a link to a video").fill(url);
  await dialog.getByRole("button", { name: "Bring in" }).click();
  await expect(dialog).toBeHidden();
}

const COOKIES = "# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tabc\n";

test("a pasted link comes into the Library, and cookies get past a sign-in", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/sign-up");
  await page.locator("#name").fill("Rosa Mendes");
  await page.locator("#email").fill(`rosa.links.${stamp}@example.test`);
  await page.locator("#password").fill("links-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill(`Mendes Media ${stamp}`);
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  await page.goto("/library");
  // An empty Library is the same panel: drop area, then a tile for each other way in.
  await page.getByRole("button", { name: "Link", exact: true }).click();
  await page
    .getByLabel("Paste a link to a video")
    .fill("https://www.tiktok.com/@mendes/video/7301");
  await page.getByRole("button", { name: "Bring in" }).click();
  await expect(page.getByLabel(/^Open V\d+ Crew interview reel$/)).toBeVisible({
    timeout: 60_000,
  });

  // YouTube asks a server to sign in.
  const youtube = "https://www.youtube.com/watch?v=needs-sign-in";
  await pasteInDialog(page, youtube);
  // Nothing about it on the Library: the download is a job on Jobs, named by its platform.
  await page.goto("/jobs");
  const failedJob = page.locator("[data-job]").filter({ hasText: "YouTube Import" });
  await expect(failedJob.getByText("Failed")).toBeVisible({ timeout: 60_000 });
  await failedJob.getByRole("button", { name: /^YouTube Import job/ }).click();
  const details = page.getByRole("dialog", { name: "YouTube Import" });
  await expect(details.getByText(/asks for a sign-in before it shares this video/)).toBeVisible();
  await details.getByRole("button", { name: "Site Sign-Ins" }).click();
  const signIns = page.getByRole("dialog", { name: "Site Sign-Ins" });
  await signIns.getByLabel("Cookies", { exact: true }).fill(COOKIES);
  await signIns.getByRole("button", { name: "Save cookies" }).click();
  const sites = signIns.getByRole("list", { name: "Sites with cookies" });
  await expect(sites.getByText("youtube.com")).toBeVisible();
  // A second site is added beside the first, not in its place; a paste with no cookies in
  // it says what to do.
  const box = signIns.getByLabel("Cookies", { exact: true });
  await box.fill("hello there");
  await expect(signIns.getByText(/There are no cookies in that/)).toBeVisible();
  await expect(signIns.getByRole("button", { name: "Save cookies" })).toBeDisabled();
  // Tabs lost on the way are mended, and a stray line is left out.
  await box.fill("my cookies:\n.vimeo.com  TRUE  /  TRUE  0  vuid  xyz");
  await expect(signIns.getByText("Ready for vimeo.com.")).toBeVisible();
  await signIns.getByRole("button", { name: "Save cookies" }).click();
  await expect(sites.getByText("vimeo.com")).toBeVisible();
  await expect(sites.getByText("youtube.com")).toBeVisible();
  // SHOTS=dir saves a screenshot of both sites kept.
  if (process.env.SHOTS) {
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${process.env.SHOTS}/10 Site Sign-Ins With Two Sites.png` });
  }
  await page.keyboard.press("Escape");
  await expect(signIns).toBeHidden();

  // Try again from the job brings the same link in, now signed in.
  await details.getByRole("button", { name: "Try again" }).click();
  await expect(details).toBeHidden();

  // The old Settings address still lands on Site Sign-Ins.
  await page.goto("/settings/integrations/video-links");
  await expect(page.getByRole("dialog", { name: "Site Sign-Ins" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByLabel(/^Open V\d+ Crew interview reel$/)).toHaveCount(2, {
    timeout: 60_000,
  });
});
