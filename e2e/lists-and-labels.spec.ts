import { expect, type Locator, type Page, test } from "./test";
import { makeFromTemplate } from "./templates";

// The polish pass of 2026-11-29, in a real browser against a real backend: list rows stand
// apart everywhere, runs say the day and time they started, pick lists read in Title Case,
// automation rows are one height however they branch, the editor has one slim header with
// its tools on the canvas, a page offers Watch How and its tour from one button, and the
// team switcher only switches teams. SHOTS=dir saves screenshots of each.

const stamp = Date.now().toString(36);
const SHOTS = process.env.SHOTS;
if (process.env.RECORD_VIDEO === "1") {
  test.use({
    video: { mode: "on", size: { width: 1440, height: 900 } },
    launchOptions: { slowMo: 250 },
  });
}
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  // Lets rows and menus finish fading in first.
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const pause = (page: Page, ms = 1200) =>
  process.env.RECORD_VIDEO === "1" ? page.waitForTimeout(ms) : Promise.resolve();

/** The space between each row and the next, in pixels. */
async function gaps(rows: Locator) {
  const boxes = await Promise.all(
    (await rows.all()).map(async (row) => (await row.boundingBox())!),
  );
  return boxes.slice(1).map((box, index) => box.y - (boxes[index].y + boxes[index].height));
}

async function quickAutomation(page: Page, name: string) {
  await page.goto("/automations/new");
  await page.getByRole("button", { name: "Empty canvas" }).first().click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  await page.getByLabel("Automation name").fill(name);
  // A step that is turned off finishes at once, so these runs need no toolkit.
  await page.getByRole("button", { name: "Add step" }).click();
  await page.getByLabel("Search steps").fill("Caption video");
  await page
    .getByRole("complementary", { name: "Steps you can add" })
    .getByRole("button", { name: "Caption video", exact: true })
    .click();
  await page.getByRole("switch", { name: "Turn this step off" }).click();
  // The editor saves by itself a moment after each change.
  await expect(page.locator("[data-save-status]")).toHaveText("Saved");
}

async function runIt(page: Page) {
  await page.getByRole("button", { name: "Run now" }).click();
  await page.getByRole("button", { name: "Run without a file" }).click();
  await expect(page).toHaveURL(/\/runs\/[a-z0-9]+$/, { timeout: 30_000 });
  await expect(page.getByText("Done").first()).toBeVisible({ timeout: 30_000 });
}

test("lists, labels and the bars around them", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Noa Reyes");
  await page.locator("#email").fill(`noa.polish.${stamp}@example.test`);
  await page.locator("#password").fill("lists-labels-e2e-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Reyes Media");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible();

  // Two runs of a quick automation, and a ready-made that branches three ways.
  await quickAutomation(page, "Chat Alert Check");
  const editorUrl = page.url();
  await runIt(page);
  await page.goto(editorUrl);
  await runIt(page);
  await page.goto("/automations/new");
  await page.getByRole("button", { name: /Every Shape From One Upload/ }).click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });

  // The editor: one slim row of name, views and what applies to the whole automation;
  // undo, export and adding steps sit on the canvas's bar.
  await page.goto(editorUrl);
  const name = (await page.getByLabel("Automation name").boundingBox())!;
  const tabs = (await page.getByRole("tablist").first().boundingBox())!;
  const run = (await page.getByRole("button", { name: "Run now" }).boundingBox())!;
  expect(Math.abs(tabs.y + tabs.height / 2 - (name.y + name.height / 2))).toBeLessThan(6);
  expect(Math.abs(run.y + run.height / 2 - (name.y + name.height / 2))).toBeLessThan(6);
  const bar = page.locator("[data-canvas-bar]").first();
  for (const tool of ["Add step", "Add note", "Undo", "Redo", "Export"]) {
    await expect(bar.getByRole("button", { name: tool })).toBeVisible();
  }
  // Watch How and the tour are one button in the top bar; none in the page.
  await expect(page.getByRole("button", { name: /Take The Tour/i })).toHaveCount(0);
  const learn = page.getByRole("button", { name: /^Watch How/ });
  await expect(learn).toHaveCount(1);
  await shot(page, "Automation Editor Header");
  await pause(page);
  await learn.click();
  await expect(page.getByRole("menuitem", { name: "Take The Tour" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Play The Video" })).toBeVisible();
  await shot(page, "Watch How And Tour In One Button");
  await pause(page);
  await page.keyboard.press("Escape");

  // Another trigger is picked from the Add step list, and what runs after this automation
  // lives on the Chain tab alone: neither has a button of its own on the canvas.
  await expect(bar.getByRole("button", { name: "Add trigger" })).toHaveCount(0);
  await expect(bar.getByRole("button", { name: /After this/ })).toHaveCount(0);
  await bar.getByRole("button", { name: "Add step" }).click();
  const list = page.getByRole("complementary", { name: "Steps you can add" });
  await expect(list.getByRole("heading", { name: "Triggers" })).toBeVisible();
  await expect(list.getByRole("button", { name: "Another trigger", exact: true })).toBeVisible();
  await shot(page, "Add Step With Triggers");
  await pause(page);
  await list.getByRole("button", { name: "Close the list of steps" }).click();

  // The automation's Runs tab: rows apart, each named by its day and time.
  await page.getByRole("tab", { name: "Runs" }).click();
  const tabRows = page.getByRole("list", { name: "Runs of this automation" }).locator("li");
  await expect(tabRows).toHaveCount(2);
  for (const gap of await gaps(tabRows)) expect(gap).toBeGreaterThanOrEqual(6);
  await expect(tabRows.first().getByRole("link")).toHaveText(
    /^(Today|Yesterday) at \d{1,2}:\d{2} [AP]M$/,
  );
  await shot(page, "Automation Runs Tab");
  await pause(page);

  // The Runs page says when each started, never "last week".
  await page.goto("/runs");
  const runRows = page.locator("li[data-run]");
  await expect(runRows).toHaveCount(2);
  await expect(runRows.first()).toContainText(/Started (Today|Yesterday) at \d{1,2}:\d{2} [AP]M/);
  await expect(page.getByRole("main")).not.toContainText(/Started (last|\d+ \w+ ago)/);
  await shot(page, "Runs With Day And Time");
  await pause(page);

  // Home lists the latest runs as the same rows as the Runs page, one card each.
  await page.goto("/");
  const latest = page.getByRole("list", { name: "Latest runs" }).locator("li[data-run]");
  await expect(latest).toHaveCount(2);
  await expect(latest.first()).toContainText(/Started (Today|Yesterday) at \d{1,2}:\d{2} [AP]M/);
  await shot(page, "Home Latest Runs");
  await pause(page);

  // Automations: every row one height, the branching one too.
  await page.goto("/automations");
  const rows = page.getByRole("list", { name: "Automations" }).locator("[data-automation]");
  await expect(rows).toHaveCount(2);
  const heights = await Promise.all(
    (await rows.all()).map(async (row) => (await row.boundingBox())!.height),
  );
  expect(Math.abs(heights[0] - heights[1])).toBeLessThanOrEqual(1);
  await expect(page.locator("[data-together='3']")).toHaveText("×3");
  await shot(page, "Automations Same Height");
  await pause(page);

  // Sidebar: the page you are on has a clear tone; hovering another a lighter one.
  const sidebar = page.locator("[data-sidebar='sidebar']").first();
  const here = sidebar.getByRole("link", { name: "Automations", exact: true });
  const other = sidebar.getByRole("link", { name: "Runs", exact: true });
  const tone = (link: Locator) => link.evaluate((el) => getComputedStyle(el).backgroundColor);
  const restingOther = await tone(other);
  await other.hover();
  await page.waitForTimeout(300);
  const hovered = await tone(other);
  expect(hovered).not.toBe(restingOther);
  expect(hovered).not.toBe(await tone(here));
  await shot(page, "Sidebar Hover");
  await pause(page);

  // Pick lists read in Title Case.
  await page.goto("/library?tab=made");
  await page.getByRole("combobox", { name: "Made by" }).click();
  await expect(page.getByRole("option", { name: "All Automations" })).toBeVisible();
  await expect(page.getByRole("option", { name: "Steps Run By Hand" })).toBeVisible();
  await expect(page.getByRole("option", { name: "Every Shape From One Upload" })).toBeVisible();
  await shot(page, "Library Made By Title Case");
  await pause(page);
  await page.keyboard.press("Escape");
  await page.goto("/help");

  // The team switcher only switches teams.
  await page.getByRole("button", { name: "Reyes Media, switch team" }).click();
  const current = page.getByRole("menuitem", { name: "Reyes Media" });
  await expect(current).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("menuitem", { name: /Settings|Invite/ })).toHaveCount(0);
  await shot(page, "Team Switcher");
  await pause(page);
  await page.keyboard.press("Escape");

  // Lists in Settings are spaced soft rows too, like every list in the app.
  await page.goto("/settings/integrations");
  const apps = page.getByRole("list", { name: "Chat" }).getByRole("listitem");
  await expect(apps.first()).toBeVisible();
  for (const gap of await gaps(apps)) expect(gap).toBeGreaterThanOrEqual(6);
  await shot(page, "Settings Integrations Spaced Rows");
  await pause(page);
  await page.goto("/settings/team");
  const people = page.getByRole("list", { name: "People on the Team" }).getByRole("listitem");
  await expect(people.first()).toBeVisible();
  const personTone = await people.first().evaluate((row) => getComputedStyle(row).backgroundColor);
  expect(personTone).not.toBe("rgba(0, 0, 0, 0)");
  await shot(page, "Settings Team Spaced Rows");
  await pause(page);
});
