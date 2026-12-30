import { expect, type Page, test } from "./test";
import { makeFromTemplate } from "./templates";

// The automation editor never scrolls sideways: not the page, not the list of steps, not
// the canvas's frame and not a step's settings, for every kind of step, at the window
// sizes people use. A step's settings once spilled past the column's edge when a scroll
// bar took up room, which left a sideways scroll bar and cut off the right side.

const stamp = Date.now().toString(36);
test.use({ actionTimeout: 20_000 });

/** Every box in the editor that can be scrolled sideways, and by how much. */
async function sideways(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    const doc = document.scrollingElement!;
    if (doc.scrollWidth > doc.clientWidth + 1)
      found.push(`the page, by ${doc.scrollWidth - doc.clientWidth}px`);
    const editor = document.querySelector('[role="tabpanel"]');
    for (const el of editor ? editor.querySelectorAll("*") : []) {
      if (!(el instanceof HTMLElement) || el.closest(".react-flow__viewport")) continue;
      const { overflowX } = getComputedStyle(el);
      if (overflowX !== "auto" && overflowX !== "scroll") continue;
      if (el.scrollWidth > el.clientWidth + 1)
        found.push(
          `${el.getAttribute("aria-label") ?? el.tagName.toLowerCase()} (${el.className.slice(0, 60)}), by ${el.scrollWidth - el.clientWidth}px`,
        );
    }
    // Nothing in a step's settings reaches past its right edge, where it would be cut off.
    const panel = document.querySelector('[aria-label="Settings for this step"]');
    if (panel) {
      const edge = panel.getBoundingClientRect().right;
      for (const el of panel.querySelectorAll("button, input, label, p, h2, h3, li")) {
        const box = el.getBoundingClientRect();
        if (box.width > 0 && box.right > edge + 1)
          found.push(
            `"${(el.textContent ?? "").trim().slice(0, 40)}" runs ${Math.round(box.right - edge)}px past the edge`,
          );
      }
    }
    return found;
  });
}

/**
 * On a narrow window a step's settings come up in a sheet over the canvas, and the canvas
 * shows the first steps near full size: closes the sheet and fits every step in view.
 */
async function closeSheet(page: Page) {
  const sheet = page.getByRole("dialog");
  if (await sheet.isVisible()) {
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  }
  await page.getByRole("button", { name: "Fit to screen" }).click();
  await page.waitForTimeout(300);
}

async function openSettings(page: Page) {
  const more = page.getByRole("button", { name: "More options" });
  if ((await more.count()) > 0 && (await more.getAttribute("aria-expanded")) !== "true")
    await more.click();
}

test("no part of the automation editor scrolls sideways, for any step, at any window size", async ({
  page,
}) => {
  test.setTimeout(900_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/sign-up");
  await page.locator("#name").fill("Noor Haddad");
  await page.locator("#email").fill(`noor.${stamp}@example.test`);
  await page.locator("#password").fill("no-sideways-e2e-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Haddad Media");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible();

  await page.goto("/automations");
  await page.getByRole("link", { name: "New automation", exact: true }).click();
  await page.getByRole("button", { name: "Empty canvas" }).first().click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });

  const palette = page.getByRole("complementary", { name: "Steps you can add" });
  const panel = page.getByRole("complementary", { name: "Settings for this step" });
  await page.getByRole("button", { name: "Add step" }).click();
  // Opens the list of steps unless it is open already (the button closes an open list).
  // The search box is always on the page, clipped to nothing while the list is closed, so
  // it reads as visible either way: only the list itself (hidden from the page's roles
  // while closed) says whether it is open. Checked again until it is, in case a click
  // lands while the columns are still moving.
  const openList = async () => {
    await expect(async () => {
      if (!(await palette.isVisible()))
        await page.getByRole("button", { name: "Add step" }).click();
      await expect(palette).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
  };
  const names = (await palette.getByRole("button").allTextContents())
    .map((name) => name.trim())
    // "Another trigger" adds a trigger, not a step, so it has no step settings.
    .filter((name) => name && name !== "Close the list of steps" && name !== "Another trigger");
  expect(names.length).toBeGreaterThan(40);

  // Every kind of step, one at a time, with its extra settings open.
  const problems: string[] = [];
  for (const name of names) {
    await openList();
    await page.getByLabel("Search steps").fill(name);
    await palette.getByRole("button", { name, exact: true }).first().click();
    await expect(panel).toBeVisible();
    await openSettings(page);
    await page.waitForTimeout(350); // the column finishes opening
    for (const problem of await sideways(page)) problems.push(`${name}: ${problem}`);
    await panel.getByRole("button", { name: "Remove step" }).click();
    // A pair such as "Recap post for LinkedIn" adds two steps: remove the one left too.
    const left = page.locator(".react-flow__node-step");
    await expect(async () => {
      if ((await left.count()) > 0) {
        await left.first().click({ timeout: 2_000 });
        await panel.getByRole("button", { name: "Remove step" }).click({ timeout: 2_000 });
      }
      await expect(left).toHaveCount(0, { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
  }
  expect(problems).toEqual([]);

  // The step in the report, and one with a long list of choices, at other window sizes.
  for (const name of ["Fit with a blurred background", "Clips for a platform"]) {
    await openList();
    await page.getByLabel("Search steps").fill(name);
    await palette.getByRole("button", { name, exact: true }).first().click();
  }
  const sizes = [
    { width: 1024, height: 700 },
    { width: 1366, height: 768 },
    { width: 1920, height: 1080 },
    { width: 390, height: 844 },
  ];
  for (const size of sizes) {
    await page.setViewportSize(size);
    for (const title of ["Fit with a blurred background", "Clips for a platform"]) {
      await closeSheet(page);
      await page.locator(".react-flow__node-step", { hasText: title }).click();
      await expect(panel).toBeVisible();
      await openSettings(page);
      await page.waitForTimeout(350);
      for (const problem of await sideways(page))
        problems.push(`${size.width}x${size.height} ${title}: ${problem}`);
    }
    // The trigger's settings too.
    await closeSheet(page);
    await page.locator(".react-flow__node-trigger").click();
    await expect(panel).toBeVisible();
    await page.waitForTimeout(350);
    for (const problem of await sideways(page))
      problems.push(`${size.width}x${size.height} trigger: ${problem}`);
    // With the list of steps open beside the settings as well.
    await closeSheet(page);
    await openList();
    await page.waitForTimeout(350);
    for (const problem of await sideways(page))
      problems.push(`${size.width}x${size.height} with the list open: ${problem}`);
  }
  expect(problems).toEqual([]);
});
