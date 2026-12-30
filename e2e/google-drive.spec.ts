import { expect, test } from "./test";

import { DRIVE_FOLDERS, GOOGLE, GOOGLE_USER } from "./google-meet-data.mjs";
import { makeFromTemplate } from "./templates";

// Google Drive both ways, in a real browser against a real backend: a member connects
// Google Drive from Settings (the Google stand-in signs in at once), the dashboard lists
// the Drive's folders with media (not the one holding only a document), two are ticked and
// brought in with one press, and their files reach the Library. Then an automation is
// switched to send its finished files to Google Drive.

const TOOLKIT = "http://127.0.0.1:8767";
const stamp = Date.now().toString(36);
if (process.env.RECORD_VIDEO === "1") {
  test.use({
    video: { mode: "on", size: { width: 1440, height: 900 } },
    launchOptions: { slowMo: 300 },
  });
}

test("connects Google Drive, ticks folders to bring in, and sends clips back", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Harbour Editor");
  await page.locator("#email").fill(`editor.drive.${stamp}@example.test`);
  await page.locator("#password").fill("drive-e2e-password-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill(`Harbour Films ${stamp}`);
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  // Integrations > Files lists Google Drive beside Dropbox.
  await page.goto("/settings/integrations?tab=files");
  await expect(page.getByRole("img", { name: "Dropbox logo" })).toBeVisible();
  await page.getByRole("link", { name: /^Google Drive/ }).click();
  await expect(page).toHaveURL(/\/settings\/integrations\/google-drive$/);

  // Each run signs in as its own Google account, since one Drive joins only one team.
  await fetch(`${GOOGLE}/stand-in/user`, {
    method: "POST",
    body: JSON.stringify({ sub: `drive-${stamp}`, email: `drive.${stamp}@harbour.test` }),
  });
  await expect(page.getByRole("heading", { level: 1, name: "Google Drive" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Google Drive logo" })).toBeVisible();
  await page.getByRole("button", { name: "Connect Google Drive" }).click();
  await expect(page).toHaveURL(/\/settings\/integrations\/google-drive$/, { timeout: 30_000 });
  await expect(page.getByText(/Your Google Drive is connected/)).toBeVisible();
  // Connected, the page opens on the folders; the account is on the Connection tab.
  await expect(page.getByRole("tab", { name: "Folders" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Connection" }).click();
  await expect(
    page.getByRole("region", { name: "Your Google Drive" }).getByText(GOOGLE_USER.name),
  ).toBeVisible();

  // The folders with media are listed; the one holding only a document is not.
  await page.getByRole("tab", { name: "Folders" }).click();
  const folders = page.getByRole("region", { name: "Folders With Media" });
  const [raw, podcast, paperwork] = DRIVE_FOLDERS;
  await expect(folders.getByText(raw.name, { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(folders.getByText(podcast.name, { exact: true })).toBeVisible();
  await expect(folders.getByText(paperwork.name, { exact: true })).toHaveCount(0);
  await folders.getByRole("checkbox", { name: `Bring in ${raw.name}` }).click();
  await folders.getByRole("checkbox", { name: `Bring in ${podcast.name}` }).click();
  await expect(folders.getByText("2 folders ticked")).toBeVisible();
  await folders.getByRole("button", { name: "Bring In 2 Folders" }).click();
  await expect(page.getByText("3 files on the way to the Library")).toBeVisible({
    timeout: 30_000,
  });
  await expect(folders.getByText("Watching")).toHaveCount(2);
  const brought = page.getByRole("region", { name: "Brought in from Google Drive" });
  await expect(brought.getByRole("link", { name: "In the Library" }).first()).toBeVisible({
    timeout: 30_000,
  });

  await page.goto("/library");
  const uploads = page.getByRole("region", { name: "Your library" });
  for (const name of ["Interview", "Street broll", "Episode 12"]) {
    await expect(uploads.getByText(name, { exact: true })).toBeVisible({ timeout: 30_000 });
  }

  // An automation switched to send its finished files to Google Drive.
  await page.goto("/automations/new");
  await page.getByRole("button", { name: /Vertical And Captioned From A Watched Folder/ }).click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  const send = page.getByRole("switch", { name: "Send finished files to Google Drive" });
  await expect(send).not.toBeChecked();
  await send.click();
  await expect(send).toBeChecked();
  await expect(page.getByText(/^takewon\//)).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("switch", { name: "Send finished files to Google Drive" }),
  ).toBeChecked();
  await page.waitForTimeout(1500);
});
