// Signing in to a deployed build of the app, and keeping its guided tours out of the way.
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const OUT = join(dirname(fileURLToPath(import.meta.url)), "out");

/** Every page that opens with a guided tour, so setup can close each one once. */
export const TOUR_PAGES = [
  "/",
  "/library",
  "/settings/brand",
  "/automations/new",
  "/calendar",
  "/review",
  "/projects",
];

export function appFrom(env = process.env) {
  const need = (name) => {
    if (!env[name]) throw new Error(`Set ${name}.`);
    return env[name];
  };
  const url = new URL(need("APP_URL"));
  return {
    origin: url.origin,
    share: url.searchParams.get("_vercel_share"),
    email: need("DEMO_EMAIL"),
    password: need("DEMO_PASSWORD"),
  };
}

/** Closes a tour card whenever one shows, the way the browser tests do (e2e/test.ts). */
export async function closeTours(page) {
  const card = page.locator("[data-tour-card]");
  await page.addLocatorHandler(card, async () => {
    await card
      .locator("button[aria-label='Close the tour']")
      .first()
      .dispatchEvent("click", undefined, { timeout: 2_000 })
      .catch(() => {});
  });
}

/**
 * The file store only lets the live app's own address read and write files from a browser, so a
 * preview's uploads and pictures would fail on CORS. The recording browser runs without that
 * check. (Routing the calls through Playwright instead loses the body of an upload.)
 */
export const LAUNCH = { args: ["--disable-web-security"] };

/**
 * A browser context signed in as the demo person. The sign-in is kept in out/session.json and
 * reused, since the app limits how often one person may sign in.
 */
export async function signedInContext(browser, app, options = {}) {
  const session = join(OUT, "session.json");
  const context = await browser.newContext({
    // Times in the app read as the team's own, not the server's UTC.
    timezoneId: "America/Los_Angeles",
    ...options,
    ...(existsSync(session) ? { storageState: session } : {}),
  });
  const page = await context.newPage();
  // A recording starts with the page, so cuts are measured from here.
  const startedAt = Date.now();
  await closeTours(page);
  await signIn(page, app);
  mkdirSync(OUT, { recursive: true });
  await context.storageState({ path: session });
  return { context, page, startedAt };
}

/** Opens the app signed in as the demo person. */
export async function signIn(page, app) {
  // A protected preview sets its access cookie on the first visit with the share token.
  if (app.share) await page.goto(`${app.origin}/?_vercel_share=${app.share}`);
  await page.goto(`${app.origin}/`);
  await page
    .getByRole("button", { name: "Toggle Sidebar" })
    .or(page.locator("#email"))
    .or(page.getByRole("heading", { name: "Name your team" }))
    .first()
    .waitFor({ timeout: 60_000 });
  if (/\/sign-in/.test(new URL(page.url()).pathname)) {
    await page.locator("#email").fill(app.email);
    await page.locator("#password").fill(app.password);
    await page.getByRole("button", { name: /^Sign in$/ }).click();
    // Signed in once the app's own menu shows (or onboarding, for a person with no team yet).
    await page
      .getByRole("button", { name: "Toggle Sidebar" })
      .or(page.getByRole("heading", { name: "Name your team" }))
      .first()
      .waitFor({ timeout: 60_000 });
  }
}

/** Waits until a page has stopped loading and its pictures are drawn. */
export async function settled(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page
    .waitForFunction(() => [...document.images].every((img) => img.complete), null, {
      timeout: 15_000,
    })
    .catch(() => {});
  await page.waitForTimeout(500);
}

/** Whether a Library tile's text has `title` on a line of its own, after the short ID like "F2". */
export function tileMatches(text, title) {
  return text.split("\n").some((line) => line.trim().replace(/^[A-Z]\d+\s+/, "") === title);
}

/** The address of a Library file's own page, found by the title on its tile. */
export async function footageUrl(page, origin, title) {
  await page.goto(`${origin}/library`);
  await settled(page);
  const tiles = await page
    .locator('a[href^="/library/"]')
    .evaluateAll((all) =>
      all.map((a) => [
        a.getAttribute("href"),
        (a.closest("li") ?? a.parentElement?.parentElement)?.innerText ?? "",
      ]),
    );
  const links = tiles.filter(([, text]) => tileMatches(text, title)).map(([href]) => href);
  if (!links.length) throw new Error(`No "${title}" in the Library. Run setup.mjs first.`);
  return origin + links[0];
}
