import { execSync } from "node:child_process";

import vectors from "../packages/license/test/vectors.json";
import { type Browser, expect, type Page, test } from "./test";

// The free-key window, n8n's "Get paid features for free (forever)", in a real browser
// against a real backend: the owner of a copy with no key opens it from the Unlock line
// on Plan & Usage, with their email filled in, and a refusal from the licence service
// shows in the window. (The test backend can't sign a real key, so it refuses.)

const PASSWORD = "free-key-e2e-1";
const stamp = Date.now().toString(36);
const OWNER = `owner.${stamp}@example.test`;
// SHOTS=dir saves screenshots.
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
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
  // She runs this copy, with a confirmed address.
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
  // This backend's own HTTP address: it holds no signing key, so it answers 404.
  env("TAKEWON_LICENSE_SERVICE_URL", "http://127.0.0.1:3211");
  // The test backend runs with a paid key (e2e/global-setup.ts); the free key is for a copy
  // with none.
  env("TAKEWON_LICENSE_KEY");
});

test.afterAll(async () => {
  env("TAKEWON_LICENSE_KEY", vectors.keys.paid.key);
  env("OPERATOR_EMAILS");
  env("TAKEWON_LICENSE_SERVICE_URL");
  await page?.context().close();
});

test("Plan & Usage offers the free key, and the window has the owner's email filled in", async () => {
  await page.goto("/settings/plan");
  const unlock = page.locator("[data-free-key-unlock]");
  await expect(unlock).toContainText("Unlock");
  await expect(unlock).toContainText("Selected features for free (forever).");
  await shot(page, "1 Plan Unlock");

  await unlock.getByRole("button", { name: "Get a Free Key" }).click();
  const window = page.getByRole("dialog", { name: "Get Extra Features for Free (Forever)" });
  await expect(window).toBeVisible();
  await expect(window.getByText("Automation Folders")).toBeVisible();
  await expect(window.getByText("Run History Search")).toBeVisible();
  await expect(window.getByLabel("Email to Send Your Licence Key To")).toHaveValue(OWNER);
  await shot(page, "2 Free Key Window");
});

test("a licence service that won't issue says so in the window", async () => {
  const window = page.getByRole("dialog");
  await window.getByRole("button", { name: "Send Me a Free Key" }).click();
  await expect(window.locator("#free-key-refusal")).toContainText("couldn't be reached");
  await window.getByRole("button", { name: "Skip" }).click();
  await expect(window).toBeHidden();
});
