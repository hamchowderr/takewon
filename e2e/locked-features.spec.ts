import { execSync } from "node:child_process";

import vectors from "../packages/license/test/vectors.json";
import { type Browser, expect, type Page, test } from "./test";

// A Community copy (self-hosted, no licence key), in a real browser against a real backend: a paid
// control stays in view, disabled, with one line naming the feature and where to get a
// key; the copy's owner gets links, and the Plan & Usage page says Community.

const PASSWORD = "locked-e2e-1";
const stamp = Date.now().toString(36);
const OWNER = `owner.${stamp}@example.test`;
// SHOTS=dir saves screenshots.
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};

const env = (name: string, value?: string) =>
  execSync(value ? `npx convex env set ${name} ${value}` : `npx convex env remove ${name}`, {
    stdio: "ignore",
  });

async function signUp(browser: Browser) {
  const context = await browser.newContext({ deviceScaleFactor: SHOTS ? 2 : 1 });
  const page = await context.newPage();
  await page.goto("/sign-up");
  await page.locator("#name").fill("Rosa Diaz");
  await page.locator("#email").fill(OWNER);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill(`Salt House ${stamp}`);
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  return page;
}

test.describe.configure({ mode: "serial" });

let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await signUp(browser);
  // She runs this copy, with a confirmed address, so she may enter its key.
  execSync(
    `npx convex run --component betterAuth adapter:updateMany '${JSON.stringify({
      input: {
        model: "user",
        where: [{ field: "email", value: OWNER }],
        update: { emailVerified: true },
      },
      paginationOpts: { numItems: 10, cursor: null },
    })}'`,
    { stdio: "pipe" },
  );
  env("OPERATOR_EMAILS", OWNER);
  // The test backend runs with a paid key (e2e/global-setup.ts); without one it is Community.
  env("TAKEWON_LICENSE_KEY");
});

test.afterAll(async () => {
  env("TAKEWON_LICENSE_KEY", vectors.keys.paid.key);
  env("OPERATOR_EMAILS");
  await page?.context().close();
});

test("inviting a teammate is in view but locked, with plans and where to enter a key", async () => {
  await page.goto("/settings/members");
  const field = page.getByLabel("Invite by email");
  await expect(field).toBeDisabled();
  await expect(page.getByRole("button", { name: "Invite", exact: true })).toBeDisabled();
  const line = page.locator("[data-locked-feature]");
  await expect(line).toContainText("Upgrade to Work as a Team");
  await expect(field).toHaveAccessibleDescription("Upgrade to Work as a Team");
  await expect(line.getByRole("link", { name: "View Plans" })).toHaveAttribute(
    "href",
    "https://takewon.com/pricing",
  );
  await shot(page, "1 Members Locked");
  await line.getByRole("link", { name: "Enter Licence Key" }).click();
  await expect(page).toHaveURL(/\/settings\/plan$/);
  await expect(page.getByText("Community", { exact: true })).toBeVisible();
  await expect(page.getByText("No licence key. Paid features are off.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Enter Licence Key" })).toBeVisible();
  await shot(page, "2 Plan Community");
});

test("a key in the Plan page link is checked on load, then taken out of the address", async () => {
  // The key email's Activate Licence Key button opens this address. A real key can't be
  // signed here, so this one fails the check and the refusal shows with the key kept.
  const bad = "TKW1.eyJ2IjoxfQ.c2lnbmF0dXJl";
  await page.goto(`/settings/plan?key=${encodeURIComponent(bad)}`);
  await expect(page).toHaveURL(/\/settings\/plan$/);
  await expect(page.getByLabel("Licence Key")).toHaveValue(bad);
  await expect(page.locator("#licence-key-refusal")).toContainText(
    "This isn't a takewon licence key.",
  );
  await expect(page.getByText("Community", { exact: true })).toBeVisible();
  await shot(page, "3 Plan Key From Link");
});
