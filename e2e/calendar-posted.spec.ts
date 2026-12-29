import { expect, pick, test } from "./test";

// Posting is by hand: in a real browser against a real backend, a planned post is approved,
// marked posted once someone has posted it, and then listed under What Went Out.

const stamp = Date.now().toString(36);
const SHOTS = process.env.CALENDAR_SHOTS;

test.use(SHOTS ? { deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } } : {});

test("a post goes from planned to approved to posted, and What Went Out lists it", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/sign-up");
  await page.locator("#name").fill("Rae Lindqvist");
  await page.locator("#email").fill(`rae.${stamp}@example.test`);
  await page.locator("#password").fill("calendar-posted-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Lindqvist Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });

  await page.goto("/calendar");
  await expect(page.getByRole("heading", { name: "Calendar", exact: true })).toBeVisible();
  await expect(page.getByText(/takewon does not post for you/)).toBeVisible();
  const side = page.getByRole("complementary", { name: "Side list" });

  await side.getByRole("button", { name: "Add Post" }).click();
  await side.getByLabel("Title").fill("Studio tour");
  await pick(side.getByLabel("Where"), "Instagram");
  await side.getByLabel("Not Scheduled Yet").check();
  await side.getByRole("button", { name: "Add Post" }).click();
  await expect(side.getByRole("heading", { name: "Post", exact: true })).toBeVisible();

  const status = side.getByRole("radiogroup", { name: "Status" });
  await expect(status.getByRole("radio", { name: "Planned" })).toBeChecked();
  await expect(side.getByText("Post it yourself, then mark it posted.")).toBeVisible();
  await status.getByRole("radio", { name: "Approved" }).click();
  await expect(status.getByRole("radio", { name: "Approved" })).toBeChecked();
  await status.getByRole("radio", { name: "Posted" }).click();
  await expect(side.getByText(/^Marked posted /)).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Post Marked Posted By Hand.png` });

  await side.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "What Went Out" }).click();
  const posted = side.getByRole("list", { name: "Posted" });
  await expect(posted.getByRole("button", { name: /Studio tour/ })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/What Went Out.png` });

  // Marked back to planned, it leaves the list.
  await posted.getByRole("button", { name: /Studio tour/ }).click();
  await status.getByRole("radio", { name: "Planned" }).click();
  await expect(status.getByRole("radio", { name: "Planned" })).toBeChecked();
  await side.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "What Went Out" }).click();
  await expect(side.getByText(/Nothing marked posted yet/)).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "What Went Out" })).toBeVisible();
  const sideways = await page.evaluate(
    () => document.scrollingElement!.scrollWidth > innerWidth + 1,
  );
  expect(sideways, "the calendar scrolls sideways on a phone").toBe(false);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Calendar On A Phone.png`, fullPage: true });
});
