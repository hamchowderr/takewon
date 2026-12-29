import { expect, test } from "./test";

// Files shows a folder as it was last read at once on the next visit, reads the bucket
// again behind it when that listing is over a minute old, and on Refresh, in a real
// browser against a real local backend and the stand-in toolkit.

const stamp = Date.now().toString(36);
const TOOLKIT = "http://127.0.0.1:8767";
// Set to a folder to keep screenshots for the pull request.
const SHOTS = process.env.FILES_SHOTS;

test("a folder opened before shows at once on the next visit", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Ines Park");
  await page.locator("#email").fill(`ines.${stamp}@example.test`);
  await page.locator("#password").fill("files-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Park Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  // Every team starts with the same folders, made in the bucket when storage is connected.
  const STARTING = ["Uploads", "Instagram", "TikTok", "YouTube", "Finished", "Brand"];
  await page.goto("/files");
  for (const name of STARTING) {
    await expect(page.getByRole("checkbox", { name: `Select ${name}` })).toBeVisible({
      timeout: 30_000,
    });
  }
  await expect(page.locator("[aria-busy='false']")).toBeVisible();
  // Each row stands apart, like the Automations list: space between one row and the next.
  const rows = page.locator("tbody > tr");
  const boxes = await Promise.all(
    (await rows.all()).map(async (row) => (await row.boundingBox())!),
  );
  const gaps = boxes.slice(1).map((box, at) => box.y - (boxes[at].y + boxes[at].height));
  expect(gaps.length).toBeGreaterThan(5);
  for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(6);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Files Starting Folders.png`, fullPage: true });

  // Away and back: the folders are on screen from the saved listing, then kept fresh.
  await page.goto("/library");
  await page.goto("/files");
  for (const name of STARTING) {
    await expect(page.getByRole("checkbox", { name: `Select ${name}` })).toBeVisible({
      timeout: 5_000,
    });
  }
  await expect(page.locator("[aria-busy='false']")).toBeVisible();
  // Read under a minute ago, so the bucket is not read again until Refresh is pressed.
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("checkbox", { name: "Select Uploads" })).toBeVisible();
  await expect(page.locator("[aria-busy='false']")).toBeVisible();
  await expect(page.getByRole("button", { name: "Refresh" })).toBeEnabled();

  // What automations made is in the Library, on its own tab.
  await page.goto("/library?tab=made");
  await expect(page.getByRole("tab", { name: "Recently Made" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByText(/No files yet/)).toBeVisible({ timeout: 30_000 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Library Recently Made.png` });
});
