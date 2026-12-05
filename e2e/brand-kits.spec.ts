import { expect, type Page, test } from "./test";

// The Brand page in a real browser against a real backend: the team's kit filled in and
// saved, a client added, and the client's kit showing what it takes from the team's until
// it is given its own.

const stamp = Date.now().toString(36);
const SHOTS = process.env.BRAND_SHOTS;

/** A picture for the pull request, once the page's fade-in has settled. */
async function shoot(page: Page, options: { path: string; fullPage: boolean }) {
  await page.waitForTimeout(800);
  await page.screenshot(options);
}

const recording = process.env.RECORD_VIDEO
  ? { dir: "test-results/brand-kits", size: { width: 1440, height: 900 } }
  : undefined;

test.use({
  video: recording ? { mode: "on", size: recording.size } : "off",
});

test("the team's kit from the Brand page, and a client's from its client page", async ({
  page,
}) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Ida Brandt");
  await page.locator("#email").fill(`ida.${stamp}@example.test`);
  await page.locator("#password").fill("brand-kits-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Brandt Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  // Setting up saves straight into the team's brand kit.
  await page.getByLabel("Main colour", { exact: true }).fill("#0EA5E9");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeHidden();

  // Brand sits in the sidebar and holds the team's own kits; clients' are on their pages.
  await page.goto("/");
  await page.getByRole("link", { name: "Brand", exact: true }).first().click();
  await expect(page).toHaveURL(/\/brand$/);
  await expect(page.getByRole("link", { name: "client page" })).toHaveAttribute("href", "/clients");
  await page.getByRole("link", { name: /Brandt Studio/ }).click();
  await expect(page).toHaveURL(/\/brand\/team$/);
  await expect(page.getByRole("heading", { name: "Brandt Studio Brand Kit" })).toBeVisible();
  await expect(page.getByLabel("Main colour", { exact: true })).toHaveValue("#0EA5E9");

  await page.getByLabel("Main colour", { exact: true }).fill("#1D4ED8");
  await page.getByLabel("Accent colour", { exact: true }).fill("#FACC15");
  await page.getByLabel("Background colour", { exact: true }).fill("#0F172A");
  await page.getByLabel("Heading font", { exact: true }).fill("Archivo");
  await page.getByLabel("Body font", { exact: true }).fill("Geist");
  await page.getByRole("button", { name: "Save brand kit" }).click();
  await expect(page.getByText("Saved").first()).toBeVisible();
  const preview = page.getByRole("figure", { name: "Preview of Brandt Studio's brand kit" });
  await expect(preview.getByText("Archivo and Geist")).toBeVisible();
  if (SHOTS) await shoot(page, { path: `${SHOTS}/team-kit.png`, fullPage: true });

  // Kept after a reload.
  await page.reload();
  await expect(page.getByLabel("Main colour", { exact: true })).toHaveValue("#1D4ED8");

  // A client, whose kit starts as the team's.
  await page.goto("/clients");
  await page.getByLabel("Client name", { exact: true }).fill("Example Studio");
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page).toHaveURL(/\/clients\/[a-z0-9]+$/);
  await expect(
    page.getByText("Nothing of its own yet, so its videos use your team's kit."),
  ).toBeVisible();
  await page.getByRole("link", { name: "Open brand kit" }).click();
  await expect(page.getByRole("heading", { name: "Example Studio Brand Kit" })).toBeVisible();
  const accent = page.locator("[data-setting-row]").filter({
    has: page.getByLabel("Accent colour", { exact: true }),
  });
  await expect(accent.getByText(/From your team's kit:/)).toContainText("#FACC15");

  // Its own main colour wins over the team's, and the rest still come from the team.
  await page.getByLabel("Main colour", { exact: true }).fill("#DC2626");
  await page.getByRole("button", { name: "Save brand kit" }).click();
  await expect(page.getByText("Saved").first()).toBeVisible();
  const main = page.locator("[data-setting-row]").filter({
    has: page.getByLabel("Main colour", { exact: true }),
  });
  await expect(main.getByText(/From your team's kit/)).toHaveCount(0);
  const clientPreview = page.getByRole("figure", {
    name: "Preview of Example Studio's brand kit",
  });
  await expect(clientPreview.getByTitle("#DC2626")).toBeVisible();
  await expect(clientPreview.getByTitle("#FACC15")).toBeVisible();
  if (SHOTS) await shoot(page, { path: `${SHOTS}/client-kit.png`, fullPage: true });

  await page.getByRole("link", { name: "Back to client" }).click();
  await expect(page.getByText(/Its own colour #DC2626/i)).toBeVisible();
});
