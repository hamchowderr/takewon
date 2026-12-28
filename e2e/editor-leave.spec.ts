import { expect, type Page, test } from "./test";

// Leaving the automation editor with changes not saved yet, in a real browser: a link in
// the app asks first, Enter saves the name, and a reload gets the browser's own warning.

const stamp = Date.now().toString(36);

async function signUp(page: Page) {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Ines Duarte");
  await page.locator("#email").fill(`ines.${stamp}@example.test`);
  await page.locator("#password").fill("editor-leave-e2e-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Leave Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible();
}

async function newAutomation(page: Page) {
  await page.goto("/automations");
  await page.getByRole("link", { name: "New automation", exact: true }).click();
  await page.getByRole("button", { name: "Empty canvas" }).first().click();
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  return page.url();
}

const nameField = (page: Page) => page.getByLabel("Automation name");
const sidebarLink = (page: Page) =>
  page.locator("[data-sidebar='sidebar']").first().getByRole("link", {
    name: "Automations",
    exact: true,
  });
const question = (page: Page) => page.getByRole("alertdialog", { name: "Save your changes?" });

test("the editor asks before unsaved changes are lost, and Enter saves the name", async ({
  page,
}) => {
  await signUp(page);
  const editor = await newAutomation(page);

  // Enter keeps a new name: Save has nothing left to do, and the name is there after a reload.
  await nameField(page).fill("Podcast clips");
  await nameField(page).press("Enter");
  await expect(page.getByRole("button", { name: "Saved" })).toBeDisabled();
  await page.reload();
  await expect(nameField(page)).toHaveValue("Podcast clips");

  // A link in the app with a change not saved asks first. Keep editing stays put.
  await nameField(page).fill("Weekly clips");
  await sidebarLink(page).click();
  await expect(question(page)).toBeVisible();
  await expect(page).toHaveURL(editor);
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(question(page)).toBeHidden();
  await expect(nameField(page)).toHaveValue("Weekly clips");

  // The back arrow too. Leave without saving goes, and the change is gone.
  await page.getByRole("link", { name: "Back to automations" }).click();
  await expect(question(page)).toBeVisible();
  await page.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).toHaveURL(/\/automations$/);
  await page.goto(editor);
  await expect(nameField(page)).toHaveValue("Podcast clips");

  // Save and leave keeps the change and goes where the link pointed.
  await nameField(page).fill("Weekly clips");
  await sidebarLink(page).click();
  await page.getByRole("button", { name: "Save and leave" }).click();
  await expect(page).toHaveURL(/\/automations$/);
  await expect(page.getByText("Weekly clips").first()).toBeVisible();

  // With nothing to save, links go straight through.
  await page.goto(editor);
  await expect(nameField(page)).toHaveValue("Weekly clips");
  await sidebarLink(page).click();
  await expect(page).toHaveURL(/\/automations$/);

  // A reload with a change not saved gets the browser's "Leave site?" warning.
  await page.goto(editor);
  await nameField(page).fill("Monthly clips");
  const warned = page.waitForEvent("dialog", (dialog) => dialog.type() === "beforeunload");
  await page.reload();
  await warned;
});
