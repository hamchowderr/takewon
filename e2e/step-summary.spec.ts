import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { makeFromTemplate } from "./templates";
import { expect, type Page, pick, test } from "./test";

// An automation builder checks what each step will do before trusting it with a client's
// videos: every step says what goes in, what comes out and the edit it makes, Crop to
// vertical is set by shape for any size of video, and a caption step's styling comes in
// named sections instead of two dozen boxes. SHOTS=dir saves a screenshot of each screen.

const builder = CUSTOMER_TYPES.find((type) => type.id === "builder")!;
const SHOTS = process.env.SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test(
  "an automation builder sees what each step does, without raw fields",
  { tag: tagsFor(builder) },
  async ({ page }) => {
    test.setTimeout(240_000);
    await setUpAs(page, builder);
    await page.goto("/automations/new");
    await page.getByRole("button", { name: "Empty canvas" }).first().click();
    await makeFromTemplate(page);
    await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });

    const palette = page.getByRole("complementary", { name: "Steps you can add" });
    const panel = page.getByRole("complementary", { name: "Settings for this step" });
    const add = async (name: string) => {
      await expect(async () => {
        if (!(await palette.isVisible()))
          await page.getByRole("button", { name: "Add step" }).click();
        await expect(palette).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 20_000 });
      await page.getByLabel("Search steps").fill(name);
      await palette.getByRole("button", { name, exact: true }).first().click();
      await expect(panel.getByRole("heading", { level: 2, name })).toBeVisible();
    };

    // Crop to vertical: what it takes, gives and does, by shape.
    await add("Crop to vertical");
    const summary = panel.getByRole("definition");
    await expect(panel.getByLabel("What this step does")).toContainText("Takesa video");
    await expect(summary.last()).toHaveText(
      "Cuts a 9:16 slice from the middle, as tall as the video, and makes it 1080 by 1920.",
    );
    await panel.getByRole("button", { name: "More options" }).click();
    await expect(panel.getByText("Crop width")).toHaveCount(0);
    await pick(panel.getByRole("combobox", { name: /Shape/ }), "1:1");
    await expect(summary.last()).toHaveText(
      "Cuts a 1:1 slice from the middle, as tall as the video, and makes it 1080 by 1080.",
    );
    await shot(page, "Crop Set By Shape");

    // Trim says what it keeps even with nothing set.
    await add("Trim video");
    await expect(summary.last()).toHaveText(
      "Keeps the whole video until a start or an end is set.",
    );

    // Caption video: the styling in sections, closed until one is opened.
    await add("Caption video");
    await expect(summary.last()).toHaveText("Writes what is said on the video.");
    await panel.getByRole("button", { name: "More options" }).click();
    const settings = panel.getByRole("group", { name: "Settings" });
    for (const section of ["Words", "Lettering", "Colours", "Place On Screen"]) {
      await expect(settings.getByRole("button", { name: section })).toBeVisible();
    }
    await expect(settings.getByLabel("Font size")).toHaveCount(0);
    await settings.getByRole("button", { name: "Lettering" }).click();
    await expect(settings.getByLabel("Font size")).toBeVisible();
    if (SHOTS) {
      // Once the section has finished opening, with the sections in view.
      await settings.getByRole("button", { name: "Words" }).scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
    }
    await shot(page, "Caption Options In Sections");
  },
);
