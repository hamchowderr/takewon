import { expect, test } from "./test";

// The product is takewon: every page title ends with it.
test("page titles carry the takewon name", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page).toHaveTitle("Sign in · takewon");
  await page.goto("/sign-up");
  await expect(page).toHaveTitle("Create account · takewon");
});
