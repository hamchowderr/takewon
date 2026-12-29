import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { expect, test } from "./test";

// A coach who skipped the first upload in setting up finds their way to connecting Zoom:
// Home keeps Connect your recordings, and an upload trigger names every recording app with
// whether it is connected and a link to connect it.

const coach = CUSTOMER_TYPES.find((type) => type.id === "coach")!;
const SHOTS = process.env.SHOTS_DIR;

test.use({ deviceScaleFactor: 2 });

test(
  "a coach sees where recordings come from and how to connect Zoom",
  { tag: tagsFor(coach) },
  async ({ page }) => {
    await setUpAs(page, coach);
    const picks = page.getByRole("list", { name: "Ready-made automations for you" });
    await picks.getByRole("checkbox", { name: /Coaching Session Pack/ }).click();
    await page.getByRole("button", { name: "Add 1 automation" }).click();
    await expect(page.getByRole("heading", { name: "Start with a video" })).toBeVisible();
    await page.getByRole("button", { name: "Skip for now" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.keyboard.press("Escape");

    // Home keeps the way back to connecting recordings.
    const setup = page.getByRole("region", { name: /^Getting started/ });
    const connect = setup.getByRole("link", { name: /Connect your recordings/ });
    await expect(connect).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Home Connect Your Recordings.png` });
    await connect.click();
    await expect(page).toHaveURL(/\/settings\/integrations\?tab=meetings$/);
    await expect(page.getByRole("link", { name: /Zoom/ }).first()).toBeVisible();

    // The automation's upload trigger names each recording app.
    await page.goto("/automations");
    await page.getByRole("link", { name: "Coaching Session Pack", exact: true }).click();
    await expect(page).toHaveURL(/\/automations\/[a-z0-9]+$/, { timeout: 30_000 });
    await page.locator(".react-flow__node-trigger").first().click();
    const panel = page.getByRole("complementary", { name: "Settings for this step" });
    const sources = panel.getByRole("list", { name: "Where uploads come from" });
    await sources.scrollIntoViewIfNeeded();
    for (const name of ["Zoom", "Microsoft Teams", "Google Meet", "Google Drive", "OneDrive"]) {
      await expect(sources.getByText(name, { exact: true })).toBeVisible();
    }
    if (SHOTS) {
      await page.screenshot({ path: `${SHOTS}/Upload Trigger Where Uploads Come From.png` });
    }
    await sources.getByRole("link", { name: "Connect Zoom" }).click();
    await expect(page).toHaveURL(/\/settings\/integrations\/zoom$/);

    // On a phone, Home's list still offers it without scrolling sideways.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(
      page.getByRole("region", { name: /^Getting started/ }).getByRole("link", {
        name: /Connect your recordings/,
      }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth > innerWidth + 1)).toBe(
      false,
    );
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Home Connect Your Recordings Phone.png` });
  },
);
