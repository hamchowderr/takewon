import { expect, type Page, test } from "./test";
import { makeFromTemplate } from "./templates";

// The automation editor keeps changes by itself, in a real browser: a moment after each
// change, on the way out by any link, on Enter in the name, and into the draft while the
// automation is on. Moving steps around adds no versions of their own.

const stamp = Date.now().toString(36);

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Ines Duarte");
  await page.locator("#email").fill(`ines.${stamp}@example.test`);
  await page.locator("#password").fill("editor-autosave-e2e-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Autosave Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible();
}

async function newAutomation(page: Page) {
  await page.goto("/automations");
  await page.getByRole("link", { name: "New automation", exact: true }).click();
  await page.getByRole("button", { name: "Empty canvas" }).first().click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  return page.url();
}

const nameField = (page: Page) => page.getByLabel("Automation name");
const saveStatus = (page: Page) => page.locator("[data-save-status]");
const sidebarLink = (page: Page) =>
  page
    .locator("[data-sidebar='sidebar']")
    .first()
    .getByRole("link", { name: "Automations", exact: true });

test("the editor saves changes by itself, on the way out and on Enter", async ({ page }) => {
  await signUp(page);
  const editor = await newAutomation(page);
  await expect(saveStatus(page)).toHaveText("Saved");
  // There is nothing to press.
  await expect(page.getByRole("button", { name: /^Save/ })).toHaveCount(0);

  // A new step and a new name are kept a moment later, and are there after a reload.
  await page.getByRole("button", { name: "Add step" }).click();
  await page.getByLabel("Search steps").fill("Caption video");
  await page
    .getByRole("complementary", { name: "Steps you can add" })
    .getByRole("button", { name: "Caption video", exact: true })
    .click();
  await nameField(page).fill("Podcast clips");
  await expect(saveStatus(page)).toHaveText("Saving…");
  await expect(saveStatus(page)).toHaveText("Saved");
  await page.reload();
  await expect(nameField(page)).toHaveValue("Podcast clips");
  await expect(page.locator(".react-flow__node-step")).toHaveCount(1);

  // Leaving straight after a change, by the sidebar, keeps it.
  await nameField(page).fill("Weekly clips");
  await sidebarLink(page).click();
  await expect(page).toHaveURL(/\/automations$/);
  await expect(page.getByText("Weekly clips").first()).toBeVisible();

  // Enter in the name keeps it at once.
  await page.goto(editor);
  await nameField(page).fill("Monthly clips");
  await nameField(page).press("Enter");
  await expect(saveStatus(page)).toHaveText("Saved");
  await page.reload();
  await expect(nameField(page)).toHaveValue("Monthly clips");

  // The edits above, made one after another, are one version, not one per save.
  await page.getByRole("tab", { name: "Versions" }).click();
  await expect(page.getByText("Version 3")).toHaveCount(0);
  await expect(page.getByText("Version 2").first()).toBeVisible();

  // Switched on, a change goes to the draft, and the live version stays as it was.
  await page.getByRole("tab", { name: "Editor" }).click();
  await page.locator("#automation-on").click();
  await expect(page.getByText("On", { exact: true })).toBeVisible();
  await nameField(page).fill("Monthly clips, new");
  await expect(saveStatus(page)).toHaveText("Draft saved");
  await expect(page.getByRole("button", { name: "Publish" })).toBeVisible();

  // A reload while a change is not saved yet gets the browser's "Leave site?" warning.
  await nameField(page).fill("Monthly clips, newer");
  const warned = page.waitForEvent("dialog", (dialog) => dialog.type() === "beforeunload");
  await page.reload();
  await warned;
});
