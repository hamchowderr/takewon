import { execSync } from "node:child_process";

import { expect, type Page, test } from "./test";

// The Toolkit page says how many of a team's jobs go to the toolkit at once, and points to
// where that is changed only when the team has that page: Settings > Toolkit is left out of
// a hosted copy, where the link used to land people on Account.

const TOOLKIT = "http://127.0.0.1:8767";
const stamp = Date.now().toString(36);
// SHOTS=dir saves screenshots.
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const env = (name: string, value?: string) =>
  execSync(value ? `npx convex env set ${name} ${value}` : `npx convex env remove ${name}`, {
    stdio: "ignore",
  });

if (SHOTS) test.use({ deviceScaleFactor: 2 });

test.afterAll(() => env("TAKEWON_EDITION"));

test("the jobs-at-once line links to Settings only where Settings has it", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Noor Haddad");
  await page.locator("#email").fill(`noor.runs.${stamp}@example.test`);
  await page.locator("#password").fill("runs-link-e2e-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill(`Quiet Room ${stamp}`);
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  // Self-hosted, on its own toolkit: the line links to where the limit is.
  await page.goto("/toolkit");
  const jobs = page.getByRole("region", { name: "Your team's jobs" });
  await expect(jobs.getByText(/Up to 3 go to the toolkit at once\./)).toBeVisible();
  const link = jobs.getByRole("link", { name: "Settings > Toolkit, under Runs" });
  await expect(link).toBeVisible();
  await shot(page, "1 Self-Hosted Toolkit Page Links To Runs");
  await link.click();
  await expect(page).toHaveURL(/\/settings\/toolkit$/);
  await expect(page.getByTestId("runs-settings").getByText("Jobs at Once")).toBeVisible();

  // Hosted: no Settings page to send anyone to, so the line says the limit and stops.
  env("TAKEWON_EDITION", "hosted");
  await page.goto("/toolkit");
  await expect(jobs.getByText("Up to 3 go to the toolkit at once.")).toBeVisible();
  await expect(jobs.getByRole("link")).toHaveCount(0);
  await expect(jobs.getByText(/Change it in/)).toHaveCount(0);
  await shot(page, "2 Hosted Toolkit Page Without The Settings Link");
});
