import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { expect, type Page, test } from "./test";

// A webinar team opens a run to grab its finished files: the files a step only handed on
// to the next one are folded away, the finished ones are shown, and the Library's tiles
// never show a black box while a video's frame loads. SHOTS=dir saves screenshots.

const webinar = CUSTOMER_TYPES.find((type) => type.id === "webinar")!;
const SHOTS = process.env.SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test(
  "a webinar team sees the finished files of a run first",
  { tag: tagsFor(webinar) },
  async ({ page }) => {
    test.setTimeout(300_000);
    await setUpAs(page, webinar);
    await page.goto("/automations");
    await page
      .getByLabel("Automation file to import")
      .setInputFiles("e2e/fixtures/trim-then-thumbnail.automation.json");
    await expect(page).toHaveURL(/\/automations\/[a-z0-9]+$/, { timeout: 30_000 });
    await page.locator("#automation-on").click();
    await expect(page.getByText("On", { exact: true })).toBeVisible();
    const automation = page.url();

    await page.goto("/library");
    await page.getByLabel("Choose files to upload").setInputFiles("e2e/fixtures/clip.webm");
    await expect(page.getByLabel(/^Open V\d+ clip$/)).toBeVisible({ timeout: 30_000 });

    await page.goto(automation);
    await page.getByRole("tab", { name: /Runs/ }).click();
    const run = page.getByRole("link", { name: /^Open the run from/ }).first();
    await expect(run).toBeVisible({ timeout: 60_000 });
    await run.click();
    await expect(page).toHaveURL(/\/runs\//);

    // The finished file is shown; the trimmed one on its way there is folded away.
    const finished = page.getByRole("list", { name: "Files from Video thumbnail" });
    await expect(finished.getByRole("button").first()).toBeVisible({ timeout: 120_000 });
    await expect(page.getByRole("list", { name: "Files from Trim video" })).toHaveCount(0);
    await shot(page, "Run Page With In-Between Files Folded");
    await page.getByRole("button", { name: "Show the file it handed on" }).click();
    await expect(page.getByRole("list", { name: "Files from Trim video" })).toBeVisible();

    // Library: every video tile shows its frame or what the file is, never a black box.
    await page.goto("/library");
    const frames = page.getByTestId("upload-frame-video");
    await expect(frames.first()).toBeVisible();
    await expect
      .poll(() =>
        frames.evaluateAll((videos) =>
          videos.every(
            (video) =>
              (video as HTMLVideoElement).readyState >= 2 ||
              getComputedStyle(video).opacity === "0",
          ),
        ),
      )
      .toBe(true);
    await shot(page, "Library Tiles");
  },
);
