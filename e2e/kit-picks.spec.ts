import { expect, test } from "./test";

// A brand kit's caption kit and titles kit, in a real browser against a real backend: the
// owner opens the team's kit, picks a caption kit and a titles kit from the library, saves,
// and they are still there after a reload.

const PASSWORD = "kit-picks-e2e-1";
const SHOTS = process.env.BRAND_SHOTS;

test.use(
  process.env.RECORD_VIDEO
    ? {
        video: { mode: "on", size: { width: 1440, height: 900 } },
        viewport: { width: 1440, height: 900 },
      }
    : {},
);

test("the team's kit picks a caption kit and a titles kit from the library", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Jordan Lee");
  await page.locator("#email").fill(`jordan.${Date.now().toString(36)}@example.test`);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Salt House");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByLabel("Main colour", { exact: true }).fill("#1D4ED8");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeHidden();

  await page.goto("/brand/team");
  const captions = page.getByLabel("Caption kit", { exact: true });
  await expect(captions).toHaveText(/Captions from Settings/);
  await captions.click();
  await page.getByRole("option", { name: "Premium Quiet" }).click();
  const titles = page.getByLabel("Titles kit", { exact: true });
  await titles.click();
  await page.getByRole("option", { name: "News Titles" }).click();
  await page.getByRole("button", { name: "Save brand kit" }).click();
  await expect(page.getByText("Saved").first()).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Caption kit", { exact: true })).toHaveText(/Premium Quiet/);
  await expect(page.getByLabel("Titles kit", { exact: true })).toHaveText(/News Titles/);
  if (SHOTS) {
    await page.getByRole("heading", { name: "Captions And Titles" }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/captions-and-titles.png` });
  }
});
