import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { expect, test } from "./test";

// A podcaster finds the job they came for: clips are offered in setup, shown first among
// the ready-mades, and found by searching the words they would use.

const podcaster = CUSTOMER_TYPES.find((type) => type.id === "podcast")!;
// SHOTS=<folder> keeps screenshots for the pull request.
const SHOTS = process.env.SHOTS;

test.use({ deviceScaleFactor: 2 });

test(
  "a podcaster is offered clips and finds them by searching podcast clips",
  { tag: tagsFor(podcaster) },
  async ({ page }) => {
    await setUpAs(page, podcaster);
    const picks = page.getByRole("list", { name: "Ready-made automations for you" });
    await expect(
      picks.getByRole("checkbox", { name: /Clips That Follow The Speaker/ }),
    ).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Podcast Setup Suggests Clips.png` });

    // On the New automation page, the ones for what they make come first.
    await page.goto("/automations/new");
    const forYou = page.getByRole("region", { name: /^For what you make/ });
    await expect(forYou.getByText("Clips That Follow The Speaker")).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Ready-Mades For What You Make.png` });

    const search = page.getByLabel("Find a ready-made automation");
    await search.fill("podcast clips");
    const results = page.getByRole("region", { name: /^Best matches/ });
    await expect(results.getByRole("button").first()).toContainText(
      /Clips (From The Episode|That Follow The Speaker)/,
    );
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Search Podcast Clips.png` });
    await search.fill("lesson");
    await expect(results.getByRole("button").first()).toContainText("Lesson Chapters");
    await search.fill("zoom");
    await expect(results.getByRole("button").first()).not.toContainText("Spotify Canvas");
    await search.fill("panel");
    await expect(results.getByText("Webinar Highlights")).toBeVisible();
    if (SHOTS) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: `${SHOTS}/Search Panel Phone.png`, fullPage: true });
    }
  },
);
