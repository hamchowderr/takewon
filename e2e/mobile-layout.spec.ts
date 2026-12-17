import { type Browser, expect, type Page, test } from "./test";

// Every main page on a small Android phone, a phone on its side and an iPad Mini held
// upright, in a real browser against a real backend: nothing scrolls sideways, nothing is
// cut off at the edge of its box, no words are squeezed into a thin column, the menu slides
// in over the page wherever a fixed menu leaves the page too little room, and the calendar
// and the file list have their own phone layouts. SHOTS=dir saves a screenshot of each.

const TOOLKIT = "http://127.0.0.1:8767";
const FILES = "http://127.0.0.1:8766";
const stamp = Date.now().toString(36);
const SHOTS = process.env.SHOTS;

const DEVICES = [
  { name: "Galaxy S8", viewport: { width: 360, height: 740 }, phone: true },
  { name: "Phone On Its Side", viewport: { width: 852, height: 393 }, phone: false },
  { name: "iPad Mini", viewport: { width: 768, height: 1024 }, phone: false },
];

const PAGES = [
  "/",
  "/inbox",
  "/automations",
  "/automations/new",
  "/runs",
  "/projects",
  "/calendar",
  "/review",
  "/clients",
  "/creators",
  "/library",
  "/files",
  "/jobs",
  "/help",
  "/agent",
  "/settings/account",
  "/settings/agent",
  "/brand",
  "/settings/captions",
  "/settings/integrations",
  "/settings/team",
];

test.describe.configure({ mode: "serial" });

let state: Awaited<ReturnType<import("@playwright/test").BrowserContext["storageState"]>>;
const made: string[] = [];

/** What runs past the window or past the box that clips it, and words squeezed thin. */
async function problems(page: Page) {
  return await page.evaluate(() => {
    const found: string[] = [];
    const name = (el: Element) =>
      `${el.tagName.toLowerCase()} "${((el as HTMLElement).innerText || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").slice(0, 40)}"`;
    const shown = (box: DOMRect) => box.width > 0 && box.height > 0;
    const pastEdge = (el: Element) => {
      const box = el.getBoundingClientRect();
      let edge = innerWidth;
      for (let up = el.parentElement; up; up = up.parentElement) {
        if (getComputedStyle(up).overflowX !== "visible") {
          edge = Math.min(edge, up.getBoundingClientRect().right);
          break;
        }
      }
      return box.right - edge;
    };
    // Whether an element is laid out on the page with something to read or press.
    const checked = (el: Element) => {
      // The canvas pans and zooms by itself; a screen reader's words take no room.
      if (el.closest(".react-flow, .sr-only, [data-slot=sheet-content]")) return false;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.position === "fixed") return false;
      const text = (el as HTMLElement).innerText?.trim() ?? "";
      return Boolean(text) || el.matches("button, a, input, img, video");
    };
    function cutOffOrSqueezed() {
      for (const el of document.querySelectorAll("main *, [data-page-frame] *")) {
        const box = el.getBoundingClientRect();
        if (!shown(box) || !checked(el)) continue;
        if (pastEdge(el) > 2 && !(el.parentElement && pastEdge(el.parentElement) > 2)) {
          found.push(`cut off: ${name(el)} by ${Math.round(pastEdge(el))}px`);
        }
        const text = (el as HTMLElement).innerText?.trim() ?? "";
        if (el.matches("p, h1, h2, h3") && box.width < 140 && text.length > 40) {
          found.push(`squeezed: ${name(el)} ${Math.round(box.width)}px wide`);
        }
      }
    }
    // A finger needs about 44px (Apple 44pt, Android 48dp, WCAG 2.5.5): buttons, text boxes,
    // pick lists and tabs are at least 40px tall on a touch screen.
    function tooSmallToTap() {
      for (const el of document.querySelectorAll(
        "main [data-slot=button], main [data-slot=input], main [data-slot=select-trigger], main [role=tab]",
      )) {
        const box = el.getBoundingClientRect();
        if (!shown(box) || el.closest(".react-flow, .sr-only")) continue;
        if (getComputedStyle(el).visibility === "hidden") continue;
        if (box.height < 39.5)
          found.push(`too small to tap: ${name(el)} ${Math.round(box.height)}px tall`);
      }
    }
    // Tabs that wrap onto a second row must grow their row, not spill over what is below.
    function spillingTabs() {
      for (const list of document.querySelectorAll("main [role=tablist]")) {
        const bottom = list.getBoundingClientRect().bottom;
        for (const tab of list.querySelectorAll("[role=tab]")) {
          const box = tab.getBoundingClientRect();
          if (box.height && box.bottom > bottom + 1) {
            found.push(
              `spills out of its tab row: ${name(tab)} by ${Math.round(box.bottom - bottom)}px`,
            );
          }
        }
      }
    }
    // Text boxes use 16px text so an iPhone doesn't zoom in when one is tapped.
    function zoomsWhenTapped() {
      for (const el of document.querySelectorAll(
        "main input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=file]), main textarea",
      )) {
        if (!shown(el.getBoundingClientRect())) continue;
        const size = parseFloat(getComputedStyle(el).fontSize);
        if (size < 16) found.push(`zooms in when tapped: ${name(el)} ${size}px text`);
      }
    }
    cutOffOrSqueezed();
    if (document.scrollingElement!.scrollWidth > innerWidth + 1) found.push("scrolls sideways");
    tooSmallToTap();
    spillingTabs();
    zoomsWhenTapped();
    return found;
  });
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function device(browser: Browser, viewport: { width: number; height: number }) {
  const context = await browser.newContext({
    storageState: state,
    viewport,
    hasTouch: true,
    isMobile: true,
  });
  return await context.newPage();
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/sign-up");
  await page.locator("#name").fill("Lea Moreau");
  await page.locator("#email").fill(`lea.mobile.${stamp}@example.test`);
  await page.locator("#password").fill("mobile-layout-e2e-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Moreau Productions");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  // A client with a long name, its project with a file waiting for review, and an upload.
  await page.goto("/clients");
  await page.getByLabel("Client name", { exact: true }).fill("Northwind Creative Agency");
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page).toHaveURL(/\/clients\/[a-z0-9]+$/);
  made.push(new URL(page.url()).pathname);
  await page.getByRole("link", { name: "New project" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Spring Launch Episode 12");
  await page.getByRole("button", { name: "Make project" }).click();
  await expect(page).toHaveURL(/\/projects\/[a-z0-9]+$/);
  made.push(new URL(page.url()).pathname);
  const toDo = page.getByRole("region", { name: "To do" });
  await toDo.getByRole("button", { name: /Full episode/ }).click();
  const panel = page.getByRole("region", { name: "Slot Full episode" });
  await panel.getByLabel("File link", { exact: true }).fill(`${FILES}/episode-12.mp4`);
  await panel.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("region", { name: "In review" })).toContainText("Full episode");

  await page.goto("/library");
  await page.getByLabel("Choose files to upload").setInputFiles("e2e/fixtures/clip.webm");
  await expect(page.getByTestId("library-tile").filter({ hasText: "clip" })).toBeVisible({
    timeout: 30_000,
  });
  state = await context.storageState();
  await context.close();
});

for (const { name, viewport } of DEVICES) {
  test(`every page fits on a ${name}`, async ({ browser }) => {
    const page = await device(browser, viewport);
    const found: string[] = [];
    for (const path of [...PAGES, ...made]) {
      await page.goto(path);
      await expect(page.locator("[data-page-frame]")).toBeVisible();
      await page.waitForLoadState("networkidle").catch(() => {});
      // Rows fade in, and a page's tour card closes itself in these specs.
      await page.waitForTimeout(800);
      for (const problem of await problems(page)) found.push(`${path}: ${problem}`);
      await shot(page, `${name} ${path.replace(/\//g, " ").trim() || "home"}`);
    }
    expect(found).toEqual([]);
    await page.context().close();
  });
}

test("a phone on its side and an upright iPad Mini slide the menu in over the page", async ({
  browser,
}) => {
  for (const viewport of [
    { width: 852, height: 393 },
    { width: 768, height: 1024 },
  ]) {
    const page = await device(browser, viewport);
    await page.goto("/");
    const home = page.getByRole("link", { name: "Home", exact: true });
    // The page has the whole width: no menu beside it.
    await expect(home).toBeHidden();
    const frame = (await page.locator("[data-page-frame]").boundingBox())!;
    expect(frame.x).toBeLessThan(20);
    await page.getByRole("button", { name: "Toggle Sidebar" }).tap();
    await expect(home).toBeVisible();
    // Picking a page puts the menu away again.
    await page.getByRole("link", { name: "Inbox", exact: true }).tap();
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(home).toBeHidden();
    await page.context().close();
  }
});

test("a phone gets its own calendar and a file list that fits", async ({ browser }) => {
  const page = await device(browser, { width: 360, height: 740 });
  await page.goto("/calendar");
  const month = page.locator("[data-phone-month]");
  await expect(month).toBeVisible();
  await expect(month.locator("[aria-pressed=true]")).toHaveCount(1);
  await shot(page, "Galaxy S8 calendar month");
  await page.getByRole("button", { name: "Week", exact: true }).tap();
  await expect(page.locator("[data-phone-week] section")).toHaveCount(7);
  await shot(page, "Galaxy S8 calendar week");

  await page.goto("/files");
  await expect(page.getByRole("columnheader", { name: "Name" })).toBeVisible();
  // The details come back on a wider screen; the name keeps the room on a phone.
  await expect(page.getByRole("columnheader", { name: "Picture size" })).toBeHidden();
  await expect(page.getByRole("columnheader", { name: "Size" })).toBeHidden();
  await page.context().close();
});

test("a phone keeps the top bar pinned while the page scrolls", async ({ browser }) => {
  const page = await device(browser, { width: 360, height: 740 });
  await page.goto("/settings/notifications");
  await expect(page.locator("[data-page-frame]")).toBeVisible();
  await page.mouse.wheel(0, 2000);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const bar = (await page.getByRole("button", { name: "Toggle Sidebar" }).boundingBox())!;
  expect(bar.y).toBeGreaterThanOrEqual(0);
  await expect(page.getByRole("button", { name: "Toggle Sidebar" })).toBeInViewport();
  await page.context().close();
});

test("takewon can be added to a Home Screen as an app of its own", async ({ page, request }) => {
  await page.goto("/sign-in");
  // The viewport fills the screen past the notch, keeps zoom, and shrinks above the keyboard.
  const viewport = await page.locator('meta[name="viewport"]').getAttribute("content");
  expect(viewport).toContain("width=device-width");
  expect(viewport).toContain("viewport-fit=cover");
  expect(viewport).toContain("interactive-widget=resizes-content");
  expect(viewport).not.toContain("user-scalable=no");
  expect(await page.locator('meta[name="theme-color"]').getAttribute("content")).toBe("#ffffff");
  expect(
    await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute("content"),
  ).toBe("takewon");
  const appleIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  expect((await request.get(appleIcon!)).status()).toBe(200);

  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (await request.get(href!)).json();
  expect(manifest).toMatchObject({ name: "takewon", start_url: "/", display: "standalone" });
  for (const icon of manifest.icons as { src: string }[]) {
    const answer = await request.get(icon.src);
    expect(answer.status(), icon.src).toBe(200);
    expect(answer.headers()["content-type"]).toContain("image/png");
  }

  // The offline page and the worker that shows it are there, the worker never kept stale.
  const worker = await request.get("/sw.js");
  expect(worker.status()).toBe(200);
  expect(worker.headers()["cache-control"]).toContain("no-cache");
  expect(await worker.text()).toContain("/offline.html");
  const offline = await request.get("/offline.html");
  expect(await offline.text()).toContain("You're offline");
});
