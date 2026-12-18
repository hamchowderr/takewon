import { expect, type Page, test } from "./test";

// The Appearance panel in a real browser: the palette in the bar opens it beside the page,
// a choice changes the whole app at once, it stays after a reload and on another computer,
// and Reset brings the app's own look back. Set SHOTS to a folder to keep screenshots.

const SHOTS = process.env.SHOTS;
const stamp = Date.now().toString(36);
const EMAIL = `nadia.panel.${stamp}@example.test`;
const PASSWORD = "panel-e2e-password-1";

test.describe.configure({ mode: "serial" });

let page: Page;

const look = (page: Page, setting: string) =>
  page.evaluate(
    (name) => document.documentElement?.getAttribute(`data-look-${name}`) ?? null,
    setting,
  );

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext({ deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/sign-up");
  await page.locator("#name").fill("Nadia Okafor");
  await page.locator("#email").fill(EMAIL);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Okafor Media");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
});

test("the palette opens the panel beside the page, not over it", async () => {
  await page.goto("/");
  await page.getByRole("button", { name: "Appearance" }).click();
  const panel = page.getByRole("complementary", { name: "Appearance" });
  await expect(panel.getByRole("heading", { name: "Appearance" })).toBeVisible();
  const panelBox = await panel.boundingBox();
  const pageBox = await page.locator("[data-page-frame]").boundingBox();
  expect(panelBox && pageBox && pageBox.x + pageBox.width <= panelBox.x + 1).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1 Appearance Panel.png` });
});

test("a choice changes the whole app at once and is kept", async () => {
  const panel = page.getByRole("complementary", { name: "Appearance" });
  await panel.getByRole("radio", { name: "Teal" }).click();
  await panel.getByRole("radio", { name: "Extra Large" }).click();
  await panel.getByRole("radio", { name: "Floating" }).click();
  await expect.poll(() => look(page, "color")).toBe("teal");
  expect(await look(page, "radius")).toBe("xl");
  await expect(page.locator("[data-variant=floating]").first()).toBeAttached();
  await panel.getByRole("combobox", { name: "Font", exact: true }).click();
  await page.getByRole("option", { name: "Poppins" }).click();
  await expect.poll(() => look(page, "font")).toBe("poppins");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2 Teal Poppins Extra Large Floating.png` });

  await page.reload();
  await expect(page.locator("[data-sidebar=sidebar]").first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => look(page, "color")).toBe("teal");
  await expect.poll(() => look(page, "font")).toBe("poppins");
});

test("the look follows the account to another computer", async ({ browser }) => {
  const other = await (await browser.newContext()).newPage();
  await other.goto("/sign-in");
  await other.locator("#email").fill(EMAIL);
  await other.locator("#password").fill(PASSWORD);
  await other.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(other).not.toHaveURL(/\/sign-in/, { timeout: 30_000 });
  await expect.poll(() => look(other, "color"), { timeout: 30_000 }).toBe("teal");
  expect(await look(other, "radius")).toBe("xl");
  await other.context().close();
});

test("Escape closes the panel and hands the keyboard back to the palette", async () => {
  await page.getByRole("button", { name: "Appearance" }).click();
  await expect(page.getByRole("heading", { name: "Appearance" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Appearance" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Appearance" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});

test("opening the agent puts the panel away, and the other way round", async () => {
  await page.getByRole("button", { name: "Open the agent" }).click();
  await expect(page.getByRole("complementary", { name: "Agent" })).toHaveAttribute(
    "data-state",
    "open",
  );
  await page.getByRole("button", { name: "Appearance" }).click();
  // Closed, the agent's panel is hidden from the accessibility tree.
  await expect(page.locator("aside[aria-label=Agent]")).toHaveAttribute("data-state", "closed");
});

test("on a phone the panel takes the page's place, with nothing sideways", async () => {
  await page.setViewportSize({ width: 393, height: 852 });
  const panel = page.getByRole("complementary", { name: "Appearance" });
  await expect(panel.getByRole("radio", { name: "Teal" })).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(393);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3 Phone.png` });
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("Reset brings back the app's own look", async () => {
  const panel = page.getByRole("complementary", { name: "Appearance" });
  await panel.getByRole("button", { name: "Reset" }).click();
  await expect.poll(() => look(page, "color")).toBeNull();
  expect(await look(page, "font")).toBeNull();
  expect(await look(page, "radius")).toBeNull();
});
