import { expect, type Page, test } from "./test";

// A person's look in a real browser: the look this browser kept is put on before the
// page is drawn, it changes the app's colors, font and corners, and with nothing
// saved on the account the app's own look comes back.

const stamp = Date.now().toString(36);

test.describe.configure({ mode: "serial" });

let page: Page;

const attribute = (page: Page, name: string) =>
  page.evaluate((name) => document.documentElement?.getAttribute(name) ?? null, name);
const variable = (page: Page, name: string) =>
  page.evaluate(
    (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
    name,
  );

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext()).newPage();
  await page.goto("/sign-up");
  await page.locator("#name").fill("Maya Ortiz");
  await page.locator("#email").fill(`maya.look.${stamp}@example.test`);
  await page.locator("#password").fill("look-e2e-password-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Example Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
});

test("a kept look is on the page before anything is drawn", async () => {
  await page.goto("/");
  const ownPrimary = await variable(page, "--primary");
  const ownRadius = await variable(page, "--radius");
  await page.evaluate(() =>
    localStorage.setItem(
      "takewon:look",
      JSON.stringify({ color: "indigo", font: "inter", radius: "xl", sidebar: "floating" }),
    ),
  );
  // Stop the account from answering, so only the head script can have put it on.
  await page.route("**/api/auth/**", (route) => route.abort());
  await page.reload({ waitUntil: "commit" });
  await expect.poll(() => attribute(page, "data-look-color")).toBe("indigo");
  expect(await variable(page, "--primary")).not.toBe(ownPrimary);
  expect(await variable(page, "--radius")).not.toBe(ownRadius);
  await page.unroute("**/api/auth/**");
});

test("the account's look wins once it answers: nothing saved is the app's own look", async () => {
  await page.reload();
  await expect(page.locator("[data-sidebar=sidebar]").first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => attribute(page, "data-look-color")).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("takewon:look"))).toBeNull();
});

test("a kept font is the font the page is drawn in", async () => {
  await page.evaluate(() =>
    localStorage.setItem("takewon:look", JSON.stringify({ font: "inter" })),
  );
  await page.route("**/api/auth/**", (route) => route.abort());
  await page.reload({ waitUntil: "commit" });
  await expect.poll(() => attribute(page, "data-look-font")).toBe("inter");
  const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(font).toMatch(/inter/i);
  await page.unroute("**/api/auth/**");
});
