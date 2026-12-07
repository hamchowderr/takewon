import { expect, type Page, test } from "./test";

// A theme color shows across the app, not only on buttons: the page you are on in the
// menu, the open tab's line, a picked filter chip and its text all take it, in light and
// in dark. With Neutral they stay grey.

const stamp = Date.now().toString(36);

test.describe.configure({ mode: "serial" });

let page: Page;

/** How far a drawn color is from grey (0 is grey), read back from a canvas. */
const tint = (page: Page, locator: string, property: string, pseudo?: string) =>
  page.evaluate(
    ([selector, name, after]) => {
      const element = document.querySelector(selector);
      if (!element) return -1;
      const color = getComputedStyle(element, after ?? null).getPropertyValue(name);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const context = canvas.getContext("2d")!;
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      return Math.max(r, g, b) - Math.min(r, g, b);
    },
    [locator, property, pseudo] as const,
  );

const CURRENT_PAGE = "[data-sidebar=menu-button][data-active=true]";
const OPEN_TAB_LINE = "[data-slot=tabs-trigger][aria-selected=true]";
const PICKED_CHIP = ".choice-chip[aria-pressed=true]";

async function pick(color: string, mode: "Light" | "Dark") {
  await page.goto("/automations");
  await page.getByRole("button", { name: "Appearance" }).click();
  const panel = page.getByRole("complementary", { name: "Appearance" });
  await panel.getByRole("radio", { name: color }).click();
  await panel.getByRole("radio", { name: mode, exact: true }).click();
  await page.keyboard.press("Escape");
}

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext()).newPage();
  await page.goto("/sign-up");
  await page.locator("#name").fill("Tomas Vidal");
  await page.locator("#email").fill(`tomas.color.${stamp}@example.test`);
  await page.locator("#password").fill("color-e2e-password-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Vidal Films");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
});

test("Neutral keeps the menu, tabs and chips grey", async () => {
  await page.goto("/automations");
  await expect(page.locator(PICKED_CHIP).first()).toBeVisible({ timeout: 30_000 });
  expect(await tint(page, CURRENT_PAGE, "background-color")).toBeLessThan(4);
  expect(await tint(page, PICKED_CHIP, "color")).toBeLessThan(4);
});

for (const mode of ["Light", "Dark"] as const) {
  test(`in ${mode}, a theme color shows on the menu, chips and tabs`, async () => {
    await pick("Blue", mode);
    await expect(page.locator(PICKED_CHIP).first()).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => tint(page, CURRENT_PAGE, "background-color")).toBeGreaterThan(12);
    expect(await tint(page, CURRENT_PAGE, "color")).toBeGreaterThan(40);
    expect(await tint(page, PICKED_CHIP, "background-color")).toBeGreaterThan(12);
    expect(await tint(page, PICKED_CHIP, "color")).toBeGreaterThan(40);

    await page.goto("/agent");
    await expect(page.locator(OPEN_TAB_LINE).first()).toBeVisible({ timeout: 30_000 });
    expect(await tint(page, OPEN_TAB_LINE, "background-color", "::after")).toBeGreaterThan(100);
  });
}
