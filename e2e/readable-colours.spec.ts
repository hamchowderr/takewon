import { expect, test } from "./test";

// Brand colours that make captions hard to read, in a real browser against a real backend:
// a navy main colour is flagged as a caption highlight that disappears on dark video, the
// readable shade it offers is used, and the kit saves with it.

const SHOTS = process.env.BRAND_SHOTS;

test.use(SHOTS ? { deviceScaleFactor: 2 } : {});

test("a dark main colour is flagged and a readable shade can be used", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Leo Park");
  await page.locator("#email").fill(`leo.${Date.now().toString(36)}@example.test`);
  await page.locator("#password").fill("readable-colours-e2e-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("The Long Table Podcast");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });

  await page.goto("/brand/team");
  await page.getByLabel("Main colour", { exact: true }).fill("#1B3A6B");
  await page.getByLabel("Background colour", { exact: true }).fill("#0F172A");
  const warnings = page.getByRole("group", { name: "Hard to read" });
  await expect(warnings).toContainText("disappears on dark video");
  await page.getByRole("heading", { name: "Colours" }).scrollIntoViewIfNeeded();
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/Brand Kit Warns About Unreadable Colours.png` });

  const fix = warnings.getByRole("button", { name: /^Use #/ }).first();
  const shade = (await fix.textContent())!.replace("Use ", "").trim();
  await fix.click();
  await expect(page.getByLabel("Main colour", { exact: true })).toHaveValue(shade);
  await page.getByRole("button", { name: "Save brand kit" }).click();
  await expect(page.getByText("Saved").first()).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Main colour", { exact: true })).toHaveValue(shade);
});
