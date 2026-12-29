import type { Page } from "./test";

/**
 * Makes the automation from the preview a template card (or Empty canvas) opened: names it
 * when the name is still empty, then presses Use this template (or Create).
 */
export async function makeFromTemplate(page: Page, name = "New automation") {
  const field = page.getByLabel("Name", { exact: true });
  if (!(await field.inputValue())) await field.fill(name);
  await page.getByRole("button", { name: /^(Use this template|Create)$/ }).click();
}
