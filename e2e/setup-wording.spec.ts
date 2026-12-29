import { CUSTOMER_TYPES, escape, setUpAs, tagsFor } from "./customer-types";
import { expect, test } from "./test";

// Setting up and Home say the same thing about what runs, coming back to setting up keeps
// what was picked, and switching an automation on says what starts it.

const coach = CUSTOMER_TYPES.find((type) => type.id === "coach")!;
// SHOTS=<folder> keeps screenshots for the pull request.
const SHOTS = process.env.SHOTS;

test.use({ deviceScaleFactor: 2 });

test(
  "a coach's setup, Home and switch all say what will happen",
  { tag: tagsFor(coach) },
  async ({ page }) => {
    await setUpAs(page, coach);
    const picks = page.getByRole("list", { name: "Ready-made automations for you" });
    for (const name of coach.suggested) {
      await picks.getByRole("checkbox", { name: new RegExp(escape(name)) }).click();
    }
    await page.getByRole("button", { name: `Add ${coach.suggested.length} automations` }).click();
    await expect(page.getByRole("heading", { name: "Start with a video" })).toBeVisible();
    await page.getByRole("button", { name: "Skip for now" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.keyboard.press("Escape");

    // Home counts them as offered on uploads, as setting up said, not as on.
    await expect(page.getByTestId("home-week")).toHaveText(
      `${coach.suggested.length} automations offered on uploads. Nothing has run this week.`,
    );
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Home Says Offered On Uploads.png` });

    // Back into setting up: the answers and the added ready-mades are still picked.
    await page.goto("/get-started");
    // The questions about the business were skipped, so they are asked first again.
    await page.getByRole("button", { name: "Skip these questions" }).click();
    await expect(page.getByRole("button", { name: /Coaching or Courses/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText(/Nothing is posted for you/)).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Where You Post Wording.png` });
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    const again = page.getByRole("list", { name: "Ready-made automations for you" });
    for (const name of coach.suggested) {
      const box = again.getByRole("checkbox", { name: new RegExp(escape(name)) });
      await expect(box).toBeChecked();
      await expect(box).toBeDisabled();
    }
    if (SHOTS) {
      await page.screenshot({ path: `${SHOTS}/Setup Keeps Added Picks.png` });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: `${SHOTS}/Setup Keeps Added Picks Phone.png`, fullPage: true });
      await page.setViewportSize({ width: 1440, height: 900 });
    }

    // Switching one off and on says what happens next.
    await page.goto("/automations");
    const name = coach.suggested[0];
    await page.getByRole("switch", { name: `${name} is on` }).click();
    await expect(page.getByText(`${name} is off. Nothing starts it`)).toBeVisible();
    await page.getByRole("switch", { name: `${name} is off` }).click();
    await expect(
      page.getByText(`${name} is on. Offered on each video upload, to run with one press.`),
    ).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Switching On Says What Happens.png` });
  },
);
