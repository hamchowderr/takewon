import { expect, type Page, test } from "./test";

import { MICROSOFT, MICROSOFT_USER } from "./microsoft-data.mjs";
import { makeFromTemplate } from "./templates";

// OneDrive files, in a real browser against a real backend: a member finds OneDrive under
// Integrations > Files, connects it with one press (the Microsoft stand-in signs in at
// once), and the page says whose OneDrive it is. Nothing to paste. Then the folders with
// footage are listed, two are ticked and brought in with one press, and their videos
// land in the Library while the documents stay in OneDrive. A video added to a watched
// folder afterwards comes in by itself. Then an automation is switched to send its
// finished files to OneDrive.

const TOOLKIT = "http://127.0.0.1:8767";

const stamp = Date.now().toString(36);
// SHOTS=dir saves screenshots.
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};

test("finds OneDrive under Files, connects it, and brings in the folders ticked", async ({
  browser,
}) => {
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

  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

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
  // Connected, the page opens on the folders; the account is on the Connection tab.
  await expect(page.getByRole("tab", { name: "Folders" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Connection" }).click();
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

  // The folders with footage are a tab beside the connection, read from the whole
  // OneDrive. The folder of documents is not listed.
  await page.goto("/settings/integrations/onedrive?tab=folders");
  const folders = page.getByRole("region", { name: "Folders With Media" });
  await expect(
    folders.getByRole("checkbox", { name: "Bring in /Raw footage", exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(folders.getByText("Documents")).toHaveCount(0);
  await shot(page, "4 OneDrive Folders");
  await folders.getByRole("checkbox", { name: "Bring in /Raw footage", exact: true }).click();
  await folders.getByRole("checkbox", { name: "Bring in /Raw footage/Day 1" }).click();
  await expect(folders.getByText("2 folders ticked")).toBeVisible();
  await folders.getByRole("button", { name: "Bring In 2 Folders" }).click();
  await expect(page.getByText("2 files on the way to the Library")).toBeVisible({
    timeout: 30_000,
  });
  await expect(folders.getByText("Watching")).toHaveCount(2);
  const brought = page.getByRole("region", { name: "Brought in from OneDrive" });
  await expect(brought.getByRole("link", { name: "In the Library" })).toHaveCount(2, {
    timeout: 30_000,
  });
  await shot(page, "5 OneDrive Brought In");

  // Someone adds a video to a watched folder; Microsoft says the OneDrive changed, and it
  // comes in by itself.
  await expect
    .poll(
      async () =>
        (
          (await (await fetch(`${MICROSOFT}/stand-in/onedrive-watches`)).json()) as {
            count: number;
          }
        ).count,
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0);
  const told = await fetch(`${MICROSOFT}/stand-in/onedrive-file`, {
    method: "POST",
    body: JSON.stringify({ id: `od-new-${stamp}`, name: "Pier sunset.mp4", folderId: "od-raw" }),
  });
  expect(((await told.json()) as { told: number }).told).toBe(1);
  await expect(brought.getByText("Pier sunset.mp4")).toBeVisible({ timeout: 30_000 });

  await page.goto("/library");
  const library = page.getByRole("region", { name: "Your library" });
  for (const name of ["Interview", "Harbour b-roll", "Pier sunset"]) {
    await expect(library.getByText(name, { exact: true })).toBeVisible({ timeout: 30_000 });
  }
  await expect(library.getByText("Invoice", { exact: true })).toHaveCount(0);
  await shot(page, "6 Library From OneDrive");

  // An automation switched to send its finished files to OneDrive, into a folder picked here.
  await page.goto("/automations/new");
  await page.getByRole("button", { name: /Vertical And Captioned From A Watched Folder/ }).click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  const send = page.getByRole("switch", { name: "Send finished files to OneDrive" });
  await expect(send).not.toBeChecked();
  await send.click();
  await expect(send).toBeChecked();
  await page
    .locator('[data-drive-send="onedrive"]')
    .getByRole("button", { name: /^\/takewon\// })
    .click();
  const folder = page.getByRole("textbox", { name: "OneDrive folder for finished files" });
  await folder.fill("/Marketing/Shorts");
  await folder.press("Enter");
  await expect(page.getByRole("button", { name: "/Marketing/Shorts" })).toBeVisible();
  await shot(page, "7 Send To OneDrive");
  await page.reload();
  await expect(page.getByRole("switch", { name: "Send finished files to OneDrive" })).toBeChecked();
  await expect(page.getByRole("button", { name: "/Marketing/Shorts" })).toBeVisible();
  await context.close();
});
