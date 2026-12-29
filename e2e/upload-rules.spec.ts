import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { expect, test } from "./test";
import type { Page } from "@playwright/test";

// A coach with two automations on every upload keeps paid course lessons out of the
// coaching clips: the trigger panel names the other automation on the same uploads, and a
// From or Name rule sends each file to the one meant for it.

const coach = CUSTOMER_TYPES.find((type) => type.id === "coach")!;
const SHOTS = process.env.SHOTS_DIR;

test.use({ deviceScaleFactor: 2 });

async function openTrigger(page: Page, name: string) {
  await page.goto("/automations");
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(/\/automations\/[a-z0-9]+$/, { timeout: 30_000 });
  await page.locator(".react-flow__node-trigger").first().click();
  return page.getByRole("complementary", { name: "Settings for this step" });
}

async function publish(page: Page) {
  await expect(page.getByText("Draft saved")).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
}

test(
  "a coach tells a coaching call from a course lesson on upload",
  { tag: tagsFor(coach) },
  async ({ page }) => {
    await setUpAs(page, coach);
    const picks = page.getByRole("list", { name: "Ready-made automations for you" });
    await picks.getByRole("checkbox", { name: /Coaching Session Pack/ }).click();
    await picks.getByRole("checkbox", { name: /Caption Every New Upload/ }).click();
    await page.getByRole("button", { name: "Add 2 automations" }).click();
    await page.getByRole("button", { name: "Skip for now" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.keyboard.press("Escape");

    // Captions run by themselves on every upload.
    let panel = await openTrigger(page, "Caption Every New Upload");
    await panel.getByRole("radio", { name: "Run by itself" }).click();
    await publish(page);

    // Coaching Session Pack, set to run by itself too, names the automation it would share
    // every upload with, and a From rule keeps it to Zoom calls.
    panel = await openTrigger(page, "Coaching Session Pack");
    await panel.getByRole("radio", { name: "Run by itself" }).click();
    const shared = panel.getByRole("region", { name: "Other automations on these uploads" });
    await expect(
      shared.getByRole("link", { name: "Change Caption Every New Upload" }),
    ).toBeVisible();
    await shared.scrollIntoViewIfNeeded();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Another Automation On Every Upload.png` });

    await panel.getByRole("combobox", { name: "Only uploads from" }).click();
    await page.getByRole("option", { name: "Zoom" }).click();
    await panel.getByLabel("Only file names with").fill("call, coaching");
    await expect(shared).toContainText("give it a rule as well");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Coaching Calls From Zoom.png` });
    await publish(page);

    // The rules are kept.
    await page.reload();
    await page.locator(".react-flow__node-trigger").first().click();
    panel = page.getByRole("complementary", { name: "Settings for this step" });
    await expect(panel.getByRole("combobox", { name: "Only uploads from" })).toHaveText("Zoom");
    await expect(panel.getByLabel("Only file names with")).toHaveValue("call, coaching");

    // On a phone, the panel does not scroll sideways.
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth > innerWidth + 1)).toBe(
      false,
    );
  },
);
