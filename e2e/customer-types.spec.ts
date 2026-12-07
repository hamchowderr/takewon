import { expect, test } from "@playwright/test";

import { CUSTOMER_TYPES, escape, scrollsSideways, setUpAs, tagsFor } from "./customer-types";

// Each customer type sets up its team the way that customer would, in a real browser
// against a real local backend: setting up offers the ready-mades made for what they make,
// adding them puts exactly those on the team's automations, and Home stops asking what
// they make. Run one type with `pnpm test:e2e --grep @podcast`.

for (const type of CUSTOMER_TYPES) {
  test(
    `${type.who} sets up and gets the ready-mades made for them`,
    { tag: tagsFor(type) },
    async ({ page }) => {
      await setUpAs(page, type);

      // Offered exactly the ones made for what they make, none ticked yet.
      const picks = page.getByRole("list", { name: "Ready-made automations for you" });
      await expect(picks.getByRole("checkbox")).toHaveCount(type.suggested.length);
      for (const name of type.suggested) {
        await expect(
          picks.getByRole("checkbox", { name: new RegExp(escape(name)) }),
        ).not.toBeChecked();
      }
      for (const width of [1280, 390]) {
        expect(await scrollsSideways(page, width), `sideways at ${width}`).toBe(false);
      }
      await page.setViewportSize({ width: 1440, height: 900 });

      for (const name of type.suggested) {
        await picks.getByRole("checkbox", { name: new RegExp(escape(name)) }).click();
      }
      const count = type.suggested.length;
      await page
        .getByRole("button", {
          name: count === 1 ? "Add 1 automation" : `Add ${count} automations`,
        })
        .click();
      await expect(
        page.getByRole("heading", { name: "Upload your first recording" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Skip for now" }).click();
      await expect(page).toHaveURL(/\/$/);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("link", { name: /Tell us what you make/ })).toHaveCount(0);

      // The team's automations are the ones they added.
      await page.goto("/automations");
      for (const name of type.suggested) {
        await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
      }
    },
  );
}
