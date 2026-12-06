import { expect, type Page, test } from "./test";

// The Jobs page in a real browser against a real backend: it opens on the steps run by
// hand from Steps, and Everything adds the steps an automation ran, each linking to its
// run. SHOTS=dir saves screenshots; RECORD_VIDEO=1 keeps a slowed-down recording.

const TOOLKIT = "http://127.0.0.1:8767";
const FILES = "http://127.0.0.1:8766";
const stamp = Date.now().toString(36);
const SHOTS = process.env.SHOTS;
if (process.env.RECORD_VIDEO === "1") {
  test.use({
    video: { mode: "on", size: { width: 1440, height: 900 } },
    launchOptions: { slowMo: 250 },
  });
}
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const pause = (page: Page, ms = 1500) =>
  process.env.RECORD_VIDEO === "1" ? page.waitForTimeout(ms) : Promise.resolve();

test("Jobs shows steps run by hand, and Everything links an automation's steps to its run", async ({
  page,
}) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Rae Okafor");
  await page.locator("#email").fill(`rae.jobs.${stamp}@example.test`);
  await page.locator("#password").fill("jobs-by-hand-e2e-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Okafor Media");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  // One step run by hand.
  await page.goto("/steps/video-thumbnail");
  await page.getByRole("textbox", { name: "Video URL" }).fill(`${FILES}/episode-12.webm`);
  await page.getByRole("button", { name: "Run step" }).click();
  await expect(page.getByText("Done", { exact: true }).first()).toBeVisible({ timeout: 60_000 });

  // An automation with two steps, started from its address.
  await page.goto("/automations");
  await page
    .getByLabel("Automation file to import")
    .setInputFiles("e2e/fixtures/episode-thumbnails.automation.json");
  await expect(page).toHaveURL(/\/automations\/.+/);
  await page.getByRole("switch").first().click();
  await expect(page.getByRole("switch").first()).toBeChecked();
  await page.locator(".react-flow__node-trigger").click();
  const hook = await page.locator("#trigger-address").inputValue();
  const started = await fetch(hook, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ file_url: `${FILES}/episode-13.webm` }),
  });
  expect(started.status).toBe(202);
  await page.goto("/runs");
  await expect(page.locator("li[data-run]").filter({ hasText: "Done" })).toHaveCount(1, {
    timeout: 60_000,
  });

  // Jobs opens on the one step run by hand, and says where the rest are.
  await page.goto("/jobs");
  await expect(page.getByRole("tab", { name: "Run By Hand" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const rows = page.locator("[data-job]");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Video thumbnail");
  await expect(page.getByRole("link", { name: "Runs", exact: true }).last()).toBeVisible();
  await shot(page, "Jobs Run By Hand");
  await pause(page, 2500);

  // Everything adds the automation's steps, each linking to its run.
  await page.getByRole("tab", { name: "Everything" }).click();
  await expect(page).toHaveURL(/\/jobs\?show=all$/);
  const fromRun = rows.filter({ hasText: "Part of a run of Episode thumbnails" });
  await expect(fromRun.first()).toBeVisible({ timeout: 15_000 });
  expect(await fromRun.count()).toBeGreaterThanOrEqual(2);
  await shot(page, "Jobs Everything");
  await pause(page, 2500);
  await fromRun
    .first()
    .getByRole("link", { name: /Part of a run of/ })
    .click();
  await expect(page).toHaveURL(/\/automations\/[a-z0-9]+\/runs\/[a-z0-9]+$/);
  await shot(page, "Jobs Link To The Run");
  await pause(page, 2500);

  // On a phone nothing scrolls sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/jobs?show=all");
  await expect(rows.first()).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(1);
  await shot(page, "Jobs Everything On A Phone");
});
