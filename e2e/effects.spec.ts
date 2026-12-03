import { expect, test } from "./test";

// The Effects page in a real browser: every effect, style and kit the team can use, found
// from the main menu, searched, and opened on its own page.

const stamp = Date.now().toString(36);
const SHOTS = process.env.EFFECTS_SHOTS;

test("the Effects page lists takewon's effects by kind, searches them and opens one", async ({
  page,
}) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Ines Duarte");
  await page.locator("#email").fill(`effects.${stamp}@example.test`);
  await page.locator("#password").fill("effects-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Duarte Media");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });

  // Effects sits in the main menu, after Library.
  await page.goto("/");
  await page.getByRole("link", { name: "Effects", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Effects" })).toBeVisible();
  const list = page.getByRole("list", { name: "Motion" });
  await expect(list.getByRole("link", { name: /Name Lower Third/ })).toBeVisible();
  await expect(list.getByRole("link", { name: /Big Words/ })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Effects Page.png`, animations: "disabled" });

  // Each kind has its own tab, kept in the address.
  await page.getByRole("tab", { name: /Motion Styles/ }).click();
  await expect(page).toHaveURL(/\?tab=styles$/);
  await expect(page.getByRole("link", { name: /Bold Hook/ })).toBeVisible();
  await page.getByRole("tab", { name: /Edit Styles/ }).click();
  await expect(page.getByRole("link", { name: /Boardroom/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Rapid Fire/ })).toBeVisible();

  // Search finds by what an effect is for.
  await page.getByRole("tab", { name: /^Motion\s*\d+$/ }).click();
  await page.getByRole("textbox", { name: "Search effects" }).fill("numbers");
  const first = page.getByRole("list", { name: "Motion" }).getByRole("listitem").first();
  await expect(first).toHaveAttribute("data-entry", "builtin:piece/stat");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Effects Search.png`, animations: "disabled" });

  // An effect's page says what it does, when to use it and how it shows.
  await first.getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: "Stat Card" })).toBeVisible();
  await expect(page.getByText("When to use it")).toBeVisible();
  await expect(page.getByText(/It sits at the side for about 3 seconds/)).toBeVisible();
  // The page uses its width: what it is for on the left, its details in a card beside it.
  await page.setViewportSize({ width: 1280, height: 900 });
  const about = (await page.getByRole("region", { name: "About it" }).boundingBox())!;
  const details = (await page.getByRole("complementary", { name: "Details" }).boundingBox())!;
  expect(details.x).toBeGreaterThan(about.x + about.width - 1);
  // It can be previewed on the team's own footage; with nothing uploaded yet, it says so.
  await expect(page.getByText("Drawn on 6 seconds of your newest video.")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Effect Page.png`, animations: "disabled" });
  await page.getByRole("button", { name: "Preview it on your video" }).click();
  await expect(page.getByText(/Upload a video first/)).toBeVisible();
  await page.getByRole("link", { name: "Effects", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Effects" })).toBeVisible();
});

test("the Effects page fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/sign-up");
  await page.locator("#name").fill("Tomas Lee");
  await page.locator("#email").fill(`effects.phone.${stamp}@example.test`);
  await page.locator("#password").fill("effects-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Lee Clips");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/effects");
  await expect(page.getByRole("heading", { level: 1, name: "Effects" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Name Lower Third/ })).toBeVisible();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(390);
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/Effects Page Phone.png`, animations: "disabled" });

  // The tabs scroll on their own; tapping one far to the right leaves the page where it is.
  const heading = page.getByRole("heading", { level: 1, name: "Effects" });
  const before = (await heading.boundingBox())!.x;
  await page.getByRole("tab", { name: /Kits/ }).click();
  await expect(page).toHaveURL(/\?tab=kits$/);
  await expect(page.getByRole("link", { name: /Vertical Audiogram/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Big Face/ })).toBeVisible();
  expect((await heading.boundingBox())!.x).toBe(before);
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/Effects Kits Phone.png`, animations: "disabled" });
});

test("an effect is previewed on a few seconds of the team's own video", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/sign-up");
  await page.locator("#name").fill("Rosa Mendes");
  await page.locator("#email").fill(`effects.preview.${stamp}@example.test`);
  await page.locator("#password").fill("effects-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Mendes Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill("http://127.0.0.1:8767");
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your own toolkit", { exact: true })).toBeVisible();

  await page.goto("/library");
  await page.getByLabel("Choose files to upload").setInputFiles("e2e/fixtures/clip.webm");
  await expect(page.getByLabel(/^Open V\d+ clip$/)).toBeVisible({ timeout: 30_000 });

  await page.goto(`/effects/view?id=${encodeURIComponent("builtin:piece/lower_third")}`);
  await expect(page.getByRole("heading", { level: 1, name: "Name Lower Third" })).toBeVisible();
  // The toolkit reads the upload's length first; until then the preview asks to wait.
  await expect(async () => {
    await page.getByRole("button", { name: "Preview it on your video" }).click();
    await expect(page.getByText("Drawing it on your video")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  const video = page.getByLabel(/^Name Lower Third on /);
  await expect(video).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("button", { name: "Preview it again" })).toBeVisible();
  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/Effect Preview.png`, animations: "disabled" });
  }
});
