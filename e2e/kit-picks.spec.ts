import { expect, test } from "./test";

// A brand kit's caption kit and titles kit, in a real browser against a real backend: the
// owner opens the team's kit, picks a caption kit and a titles kit from the library, saves,
// and they are still there after a reload. The caption kit is the team's one caption look,
// so Settings > Captions shows the same styles.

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

test.use(SHOTS ? { deviceScaleFactor: 2 } : {});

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
  await expect(captions).toHaveText(/Short-Form Punch/);
  await captions.click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Caption Kit Picker With Previews.png` });
  await page.getByRole("option", { name: "Premium Quiet" }).click();
  const titles = page.getByLabel("Titles kit", { exact: true });
  await titles.click();
  await page.getByRole("option", { name: "News Titles" }).click();
  await page.getByRole("button", { name: "Save brand kit" }).click();
  await expect(page.getByText("Saved").first()).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Caption kit", { exact: true })).toHaveText(/Premium Quiet/);
  await expect(page.getByLabel("Titles kit", { exact: true })).toHaveText(/News Titles/);
  const shapes = page.getByRole("list", { name: "Captions on each shape" });
  await expect(shapes).toContainText("Vertical: Quiet");
  await expect(shapes).toContainText("Wide: Arthouse");
  if (SHOTS) {
    await page.getByRole("heading", { name: "Captions And Titles" }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/Brand Kit Caption Look.png` });
  }

  // Settings shows the same look the brand kit picked.
  await page.goto("/settings/captions");
  await page.getByRole("tab", { name: "Style For Each Shape" }).click();
  await expect(page.locator("#caption-shape-vertical")).toHaveText(/Quiet/);
  await expect(page.locator("#caption-shape-wide")).toHaveText(/Arthouse/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Settings Shows The Same Look.png` });
});
