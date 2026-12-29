import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { makeFromTemplate } from "./templates";
import { expect, test } from "./test";

// A podcaster's clip ready-made picks each episode's best moments, says how many clips it
// makes, and makes them for the app they picked first in setting up (YouTube).

const podcaster = CUSTOMER_TYPES.find((type) => type.id === "podcast")!;
// SHOTS=<folder> keeps screenshots for the pull request.
const SHOTS = process.env.SHOTS;

test.use({ deviceScaleFactor: 2 });

test(
  "a podcaster's clip ready-made picks 5 best moments for the app picked first",
  { tag: tagsFor(podcaster) },
  async ({ page }) => {
    await setUpAs(page, podcaster);

    await page.goto("/automations/new");
    await page.getByLabel("Find a ready-made automation").fill("best moments");
    await page
      .getByRole("region", { name: /^Best matches/ })
      .getByRole("button", { name: /Best Clips That Follow The Speaker/ })
      .click();
    await expect(page.getByText("5 best moments as vertical clips")).toBeVisible();
    await makeFromTemplate(page);
    await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });

    await page.locator(".react-flow__node-step", { hasText: "Best Moments" }).click();
    const panel = page.getByLabel("Settings for this step");
    await expect(panel.getByLabel("Clips per video")).toHaveValue("5");
    await expect(panel.getByRole("radio", { name: /^YouTube Shorts,/ })).toBeChecked();
    await expect(panel.getByLabel("Length")).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Clips Per Video On Best Moments.png` });
    if (SHOTS) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/Clips Per Video On Best Moments Phone.png` });
    }
  },
);
