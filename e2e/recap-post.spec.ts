import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { makeFromTemplate } from "./templates";
import { expect, test } from "./test";

// A webinar team finds a LinkedIn recap post by searching "recap", both among the
// ready-mades and in the list of steps to add. Nothing is posted for them.

const webinar = CUSTOMER_TYPES.find((type) => type.id === "webinar")!;
// SHOTS=<folder> keeps screenshots for the pull request.
const SHOTS = process.env.SHOTS;

test.use({ deviceScaleFactor: 2 });

test(
  "a webinar team finds a recap post by searching recap",
  { tag: tagsFor(webinar) },
  async ({ page }) => {
    await setUpAs(page, webinar);

    await page.goto("/automations/new");
    await page.getByLabel("Find a ready-made automation").fill("recap");
    const results = page.getByRole("region", { name: /^Best matches/ });
    await expect(results.getByRole("button").first()).toContainText("LinkedIn Recap Post");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Search Recap.png` });
    await results.getByRole("button", { name: /LinkedIn Recap Post/ }).click();
    const preview = page.getByRole("region", { name: "LinkedIn Recap Post" });
    await expect(preview.getByText("Nothing is posted for you.")).toBeVisible();
    await expect(preview.getByText("Write a recap post")).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Recap Post Preview.png` });
    await makeFromTemplate(page);
    await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
    await expect(
      page.locator(".react-flow__node-step", { hasText: "Write a recap post" }),
    ).toBeVisible();

    // The same pair from the list of steps, on an empty canvas.
    await page.goto("/automations/new");
    await page.getByRole("button", { name: "Empty canvas" }).click();
    await makeFromTemplate(page, "Webinar recap");
    await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
    const palette = page.getByRole("complementary", { name: "Steps you can add" });
    await expect(async () => {
      if (!(await palette.isVisible()))
        await page.getByRole("button", { name: "Add step" }).click();
      await expect(palette).toBeVisible({ timeout: 2_000 });
    }).toPass();
    await page.getByLabel("Search steps").fill("recap");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Add Step Recap.png` });
    await palette.getByRole("button", { name: "Recap post for LinkedIn" }).click();
    await expect(
      page.locator(".react-flow__node-step", { hasText: "Write a recap post" }),
    ).toBeVisible();
    await expect(page.locator(".react-flow__node-step", { hasText: "Chapters" })).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Recap Post On The Canvas.png` });
    if (SHOTS) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/Recap Post On The Canvas Phone.png` });
    }
  },
);
