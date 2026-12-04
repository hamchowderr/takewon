import { expect, type Page, test } from "./test";

import { MICROSOFT, MICROSOFT_USER } from "./microsoft-data.mjs";

// OneDrive files, in a real browser against a real backend: a member finds OneDrive under
// Integrations > Files, connects it with one press (the Microsoft stand-in signs in at
// once), and the page says whose OneDrive it is. Nothing to paste.

const stamp = Date.now().toString(36);
// SHOTS=dir saves screenshots.
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};

test("finds OneDrive under Files and connects it with one press", async ({ browser }) => {
  const context = await browser.newContext({ deviceScaleFactor: SHOTS ? 2 : 1 });
  const page = await context.newPage();
  await page.goto("/sign-up");
  await page.locator("#name").fill("Harbour Editor");
  await page.locator("#email").fill(`editor.onedrive.${stamp}@example.test`);
  await page.locator("#password").fill("onedrive-e2e-password-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill(`Harbour Films ${stamp}`);
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });

  // Each run signs in as its own Microsoft account: one OneDrive belongs to one team.
  await fetch(`${MICROSOFT}/stand-in/user`, {
    method: "POST",
    body: JSON.stringify({ id: `ms-onedrive-${stamp}`, displayName: "Harbour Editor" }),
  });

  await page.goto("/settings/integrations?tab=files");
  const row = page.locator('[data-integration="onedrive"]');
  await expect(row).toBeVisible();
  await expect(row.getByRole("img", { name: "OneDrive logo" })).toBeVisible();
  await shot(page, "1 Files Tab");
  await row.click();

  await expect(page).toHaveURL(/\/settings\/integrations\/onedrive$/);
  await expect(page.getByRole("heading", { level: 1, name: "OneDrive" })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await shot(page, "2 OneDrive Not Connected");
  await page.getByRole("button", { name: "Connect OneDrive" }).click();

  await expect(page).toHaveURL(/\/settings\/integrations\/onedrive$/, { timeout: 30_000 });
  await expect(page.getByText("Your OneDrive is connected.")).toBeVisible();
  const mine = page.getByRole("region", { name: "Your OneDrive" });
  await expect(mine.getByText("Harbour Editor")).toBeVisible();
  await expect(mine.getByText(MICROSOFT_USER.mail)).toBeVisible();
  await shot(page, "3 OneDrive Connected");

  // Microsoft 365 recordings stay off: connecting OneDrive does not switch them on.
  await page.goto("/settings/integrations?tab=meetings");
  await expect(page.locator('[data-integration="microsoft"] [data-state="connected"]')).toHaveCount(
    0,
  );
  await page.goto("/settings/integrations?tab=files");
  await expect(row.getByText("Connected")).toBeVisible();
  await context.close();
});
