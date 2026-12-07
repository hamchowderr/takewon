import { execSync } from "node:child_process";

import { type Browser, expect, type Page, test } from "./test";

// Chowderr's Settings clean-up (2026-11-28), in a real browser against a real backend:
// - the platform owner's team on the toolkit he lends everyone, saved over http while the
//   lent address is https, reads as ours, with that toolkit's details and load for him;
// - AI Apps and Sending Email show their page right in the tab, nothing to click;
// - Video Links left Integrations: its cookies are Site Sign-Ins, beside Paste a link;
// - Account has no grey panels.

const PASSWORD = "cleanup-e2e-1";
const stamp = Date.now().toString(36);
const OWNER = `owner.${stamp}@example.test`;
const TOOLKIT = "http://127.0.0.1:8767";
// RECORD_VIDEO=dir keeps a recording; SHOTS=dir saves screenshots.
const RECORD = process.env.RECORD_VIDEO;
const SHOTS = process.env.SHOTS;
const pause = (page: Page, ms = 1200) => page.waitForTimeout(RECORD ? ms : 0);
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const env = (name: string, value?: string) =>
  execSync(value ? `npx convex env set ${name} ${value}` : `npx convex env remove ${name}`, {
    stdio: "ignore",
  });

async function signUp(browser: Browser) {
  const context = await browser.newContext({
    deviceScaleFactor: SHOTS ? 2 : 1,
    ...(RECORD ? { recordVideo: { dir: RECORD, size: { width: 1440, height: 900 } } } : {}),
  });
  const page = await context.newPage();
  await page.goto("/sign-up");
  await page.locator("#name").fill("Chris Park");
  await page.locator("#email").fill(OWNER);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill(`Platform ${stamp}`);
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
  // His team saved the lent toolkit as http://, while the lent address is https://.
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();
  env("OPERATOR_EMAILS", OWNER);
  env("HOSTED_TOOLKIT_URL", TOOLKIT.replace("http://", "https://"));
});

test.afterAll(async () => {
  env("OPERATOR_EMAILS");
  env("HOSTED_TOOLKIT_URL");
  await page?.context().close();
});

test("the platform owner sees the toolkit he runs, not one of his own", async () => {
  test.setTimeout(120_000);
  await page.goto("/settings/toolkit");
  await expect(page.getByText("Ours, Run for You")).toBeVisible();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toHaveCount(0);
  const run = page.getByTestId("toolkit-you-run");
  await expect(run.getByText(TOOLKIT)).toBeVisible();
  await expect(page.getByRole("button", { name: "Use Your Own Toolkit" })).toHaveCount(0);
  await pause(page, 2000);
  await shot(page, "1 Toolkit Settings For The Platform Owner");

  // Its load, which other teams on it never see, is on the Toolkit page in the sidebar.
  await page.goto("/toolkit");
  await expect(page.getByRole("button", { name: "Check now" })).toBeVisible();
  await pause(page, 2000);
  await shot(page, "2 Toolkit Load For The Platform Owner");
});

test("AI Apps and Sending Email show their page in the tab", async () => {
  await page.goto("/settings/integrations?tab=ai-apps");
  const mcp = page.getByRole("region", { name: "MCP" });
  await expect(mcp.getByText("Server Address", { exact: true })).toBeVisible();
  await pause(page, 2000);
  await shot(page, "3 AI Apps Without A Click");
  await page.getByRole("tab", { name: "Sending Email" }).click();
  await expect(
    page
      .getByRole("region", { name: "Email" })
      .getByText(/toSend/)
      .first(),
  ).toBeVisible();
  await pause(page, 2000);
  await shot(page, "4 Sending Email Without A Click");

  // Files lists the file stores, Dropbox, Google Drive and OneDrive: Video Links is not an app.
  await page.getByRole("tab", { name: "Files" }).click();
  await expect(page.locator('[data-integration="dropbox"]')).toBeVisible();
  await expect(page.locator('[data-integration="google-drive"]')).toBeVisible();
  await expect(page.locator('[data-integration="onedrive"]')).toBeVisible();
  await expect(page.getByText("Video Links")).toHaveCount(0);
});

test("Site Sign-Ins sits beside Paste a link, and the old address lands there", async () => {
  await page.goto("/library");
  // The empty Library's upload panel: the Link tile opens the link field and its sign-ins.
  await page.getByRole("button", { name: "Link", exact: true }).click();
  await page.getByText("Site Sign-Ins").first().click();
  const dialog = page.getByRole("dialog", { name: "Site Sign-Ins" });
  const cookies = dialog.getByLabel("Cookies", { exact: true });
  await expect(cookies).toBeVisible();
  // A pasted file's long lines wrap inside the dialog instead of pushing past its edge.
  await cookies.fill(`.youtube.com\tTRUE\t/\tTRUE\t0\tLONG\t${"x".repeat(400)}`);
  await page.waitForTimeout(300);
  const edge = await dialog.evaluate((element) => element.clientWidth);
  const box = (await cookies.boundingBox())!;
  const left = (await dialog.boundingBox())!.x;
  expect(box.x + box.width - left).toBeLessThanOrEqual(edge);
  await cookies.fill("");
  await pause(page, 2000);
  await shot(page, "5 Site Sign-Ins In The Library");
  await page.keyboard.press("Escape");

  await page.goto("/settings/integrations/video-links");
  await expect(page).toHaveURL(/\/library\?open=site-sign-ins$/);
  await expect(page.getByRole("dialog", { name: "Site Sign-Ins" })).toBeVisible();
});

test("Account sits on the page, with no grey panels", async () => {
  await page.goto("/settings/account");
  const profile = page.getByTestId("account-profile");
  await expect(profile.getByRole("heading", { name: "Email Address" })).toBeVisible();
  const backgrounds = await profile
    .locator("[data-slot=card], [data-slot=card-footer]")
    .evaluateAll((cards) => cards.map((card) => getComputedStyle(card).backgroundColor));
  expect(backgrounds.length).toBeGreaterThan(0);
  for (const colour of backgrounds) expect(colour).toBe("rgba(0, 0, 0, 0)");
  // Wait for the boxes themselves, not their loading shapes.
  await expect(profile.locator("input[type=email]").first()).toBeVisible();
  // Text boxes are no wider than what goes in them (28rem at most).
  const widths = await profile
    .locator("input[type=text], input[type=email], input:not([type])")
    .evaluateAll((inputs) => inputs.map((input) => input.getBoundingClientRect().width));
  expect(widths.length).toBeGreaterThan(0);
  for (const width of widths) expect(width).toBeLessThanOrEqual(448);
  await pause(page, 2000);
  await shot(page, "6 Account Without Grey Panels");
  await page.getByRole("tab", { name: "Password And Devices" }).click();
  await expect(page.getByRole("heading", { name: "Where You're Signed In" })).toBeVisible();
  await pause(page, 2000);
  await shot(page, "7 Password And Devices Without Grey Panels");
});

test("a team that does not run the toolkit sees the same Toolkit page, load and all", async () => {
  env("OPERATOR_EMAILS");
  await page.goto("/toolkit");
  await expect(page.getByRole("region", { name: "CPU" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("region", { name: "Your team's jobs" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Toolkit", exact: true }).first()).toBeVisible();
  await pause(page, 2000);
  await shot(page, "8 Toolkit Page For A Customer");
  // Settings still offers them their own.
  await page.goto("/settings/toolkit");
  await expect(page.getByRole("button", { name: "Use Your Own Toolkit" })).toBeVisible();
  await shot(page, "9 Toolkit Settings For A Customer");
});
