import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { expect, test } from "./test";

// Browsing ready-made automations saves nothing: a card opens a preview with its steps and
// a name, and only Use this template makes the automation.

const agency = CUSTOMER_TYPES.find((type) => type.id === "agency")!;
// SHOTS=<folder> keeps screenshots of the preview for the pull request.
const SHOTS = process.env.SHOTS;

test.use({ deviceScaleFactor: 2 });

test(
  "an agency previews templates and names the one it uses",
  { tag: tagsFor(agency) },
  async ({ page }) => {
    await setUpAs(page, agency);

    await page.goto("/automations/new");
    await page.getByRole("button", { name: /Clips For Social/ }).click();
    const preview = page.getByRole("region", { name: "Clips For Social" });
    await expect(preview.getByRole("listitem").first()).toHaveText(/^Starts when/);
    await expect(preview.getByLabel("Name")).toHaveValue("Clips For Social");
    if (SHOTS) {
      await page.screenshot({ path: `${SHOTS}/Template Preview Before Creating.png` });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({
        path: `${SHOTS}/Template Preview Before Creating Phone.png`,
        fullPage: true,
      });
      await page.setViewportSize({ width: 1280, height: 800 });
    }

    // Back, then an empty canvas left without a name: nothing is saved.
    await preview.getByRole("button", { name: "Back to templates" }).click();
    await page.getByRole("button", { name: "Empty canvas" }).click();
    await expect(page.getByRole("button", { name: "Create" })).toBeDisabled();
    await page.getByRole("button", { name: "Back to templates" }).click();
    await page.goto("/automations");
    await expect(page.getByText("Start from a template")).toBeVisible();

    // Used with its own name: made and opened on the canvas under that name.
    await page.goto("/automations/new");
    await page.getByRole("button", { name: /Clips For Social/ }).click();
    await page.getByLabel("Name").fill("Maya's Client Clips");
    await page.getByRole("button", { name: "Use this template" }).click();
    await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
    await expect(page.getByLabel("Automation name")).toHaveValue("Maya's Client Clips");
    await page.goto("/automations");
    await expect(
      page.getByRole("link", { name: "Maya's Client Clips", exact: true }),
    ).toBeVisible();
  },
);
