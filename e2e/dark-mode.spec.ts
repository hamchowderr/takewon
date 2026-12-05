import { expect, type Page, test } from "./test";

// Dark mode in a real browser: picked in the Appearance panel, the whole app turns dark,
// the phone's bars follow, and no page keeps a bright block. Set SHOTS to keep screenshots.

const SHOTS = process.env.SHOTS;
const stamp = Date.now().toString(36);

test.describe.configure({ mode: "serial" });

let page: Page;

const PAGES = [
  "/",
  "/inbox",
  "/automations",
  "/agent",
  "/runs",
  "/projects/new",
  "/calendar",
  "/review",
  "/library",
  "/effects",
  "/brand",
  "/brand/me",
  "/steps",
  "/toolkit",
  "/help",
  "/settings/integrations",
];

/** The color the phone's own bars take, from every theme-color tag on the page. */
const themeColors = (page: Page) =>
  page.evaluate(() => [
    ...new Set(
      Array.from(document.querySelectorAll('meta[name="theme-color"]'), (meta) =>
        meta.getAttribute("content"),
      ),
    ),
  ]);

/** Blocks of bright background big enough to see, other than pictures and video. */
function brightBlocks(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      if (el.closest("img, video, canvas, svg, [data-allow-bright]")) continue;
      const box = el.getBoundingClientRect();
      if (box.width * box.height < 600) continue;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || Number(style.opacity) === 0) continue;
      const m = style.backgroundColor.match(/rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?/);
      if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) continue;
      if ((Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 > 200)
        found.push(`${el.tagName.toLowerCase()} ${String(el.className).slice(0, 60)}`);
    }
    return found;
  });
}

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext({ deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/sign-up");
  await page.locator("#name").fill("Dana Reyes");
  await page.locator("#email").fill(`dana.dark.${stamp}@example.test`);
  await page.locator("#password").fill("dark-e2e-password-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Reyes Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
});

test("Dark in the panel turns the whole app dark, phone bars included", async () => {
  await page.goto("/");
  await page.getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await expect.poll(() => themeColors(page)).toEqual(["#0a0a0a"]);
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(background).not.toBe("rgb(255, 255, 255)");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/4 Dark Home With Panel.png` });
  await page.getByRole("button", { name: "Close Appearance" }).click();
});

test("dark stays after a reload, before the account answers", async () => {
  await page.route("**/api/auth/**", (route) => route.abort());
  await page.reload({ waitUntil: "commit" });
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.unroute("**/api/auth/**");
});

for (const path of PAGES) {
  test(`no bright blocks on ${path} in dark`, async () => {
    await page.goto(path);
    await expect(page.locator("[data-sidebar=sidebar]").first()).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState("networkidle");
    expect(await brightBlocks(page)).toEqual([]);
  });
}

test("Light brings the app's own light look back", async () => {
  await page.goto("/");
  await page.getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Light" }).click();
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  await expect.poll(() => themeColors(page)).toEqual(["#ffffff"]);
});
