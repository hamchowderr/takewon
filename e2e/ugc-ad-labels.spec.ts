import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { makeFromTemplate } from "./templates";
import { expect, type Page, pick, test } from "./test";

// A UGC team's ad variants from creator folders: the three shape rows are named for their
// shape on the canvas, the hook and ending takes say they come from each creator's folders
// instead of showing empty boxes, and the shape step can write "Paid partnership" on the
// picture. SHOTS=dir saves a screenshot of each screen.

const ugc = CUSTOMER_TYPES.find((type) => type.id === "ugc")!;
const SHOTS = process.env.SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test(
  "a UGC team's ad variants name each shape and fill takes from the folders",
  { tag: tagsFor(ugc) },
  async ({ page }) => {
    test.setTimeout(240_000);
    await setUpAs(page, ugc);
    await page.goto("/automations/new");
    await page.getByLabel("Find a ready-made automation").fill("creator folders");
    await page.getByText("UGC Ad Variants From Creator Folders", { exact: true }).click();
    await makeFromTemplate(page);
    await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });

    const node = (name: string) =>
      page.locator(".react-flow__node-step").filter({ hasText: name }).first();
    for (const shape of ["9:16", "4:5", "16:9"]) {
      await expect(node(`Fit to ${shape}`)).toBeVisible();
      await expect(node(`Captions ${shape}`)).toBeVisible();
    }
    await shot(page, "Ad Shapes Named On The Canvas");

    const panel = page.getByRole("complementary", { name: "Settings for this step" });
    await expect(async () => {
      await node("Hook And Ending Variants").click();
      await expect(panel.getByText("Handled for you")).toBeVisible({ timeout: 2_000 });
    }).toPass();
    await expect(panel.getByRole("textbox", { name: /Hook take 2/ })).toHaveCount(0);
    await expect(panel.getByRole("textbox", { name: /Creator/ })).toHaveCount(0);
    await expect(panel.getByText(/hook takes from their hooks folder/)).toBeVisible();
    await expect(panel.getByText(/name of the creator's folder/)).toBeVisible();
    await shot(page, "Hook Takes From Creator Folders");

    await expect(async () => {
      await node("Fit to 9:16").click();
      await expect(panel.getByRole("button", { name: "More options" })).toBeVisible({
        timeout: 2_000,
      });
    }).toPass();
    await panel.getByRole("button", { name: "More options" }).click();
    await pick(panel.getByRole("combobox", { name: /On-screen ad label/ }), "Paid partnership");
    await expect(panel.getByRole("combobox", { name: /On-screen ad label/ })).toContainText(
      "Paid partnership",
    );
    await shot(page, "On-Screen Ad Label");
  },
);
