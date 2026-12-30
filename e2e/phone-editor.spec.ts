import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { expect, type Page, test } from "./test";

// A coach opens their automation on a phone between calls: the steps are drawn big enough
// to read, tapping one brings its settings up from the bottom of the screen instead of
// opening them out of sight under the canvas, and nothing sits over the page.
// SHOTS=dir saves a screenshot of each screen.

const coach = CUSTOMER_TYPES.find((type) => type.id === "coach")!;
const SHOTS = process.env.SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** How far the canvas is zoomed: 1 is full size. */
async function zoom(page: Page) {
  return page
    .locator(".react-flow__viewport")
    .evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a);
}

test(
  "a coach reads and changes their automation on a phone",
  { tag: tagsFor(coach) },
  async ({ page, browser }) => {
    test.setTimeout(240_000);
    await setUpAs(page, coach);
    const picks = page.getByRole("list", { name: "Ready-made automations for you" });
    await picks.getByRole("checkbox", { name: /Coaching Session Pack/ }).click();
    await page.getByRole("button", { name: /^Add \d automations?$/ }).click();
    await page.getByRole("button", { name: "Skip for now" }).click();
    await expect(page).toHaveURL(/\/$/);

    const context = await browser.newContext({
      storageState: await page.context().storageState(),
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    const phone = await context.newPage();
    await phone.goto("/automations");
    await phone.getByRole("link", { name: "Coaching Session Pack", exact: true }).click();
    await expect(phone).toHaveURL(/\/automations\/[a-z0-9]+$/);
    const trigger = phone.locator(".react-flow__node-trigger");
    await expect(trigger).toBeVisible();

    // Near full size, the first step at the left and the next one in view to swipe to.
    await expect.poll(() => zoom(phone)).toBeGreaterThanOrEqual(0.8);
    const canvas = (await phone.getByTestId("canvas").boundingBox())!;
    const first = (await trigger.boundingBox())!;
    expect(first.x).toBeGreaterThanOrEqual(canvas.x);
    expect(first.x + first.width).toBeLessThanOrEqual(canvas.x + canvas.width / 2);
    const name = trigger.getByText("New upload", { exact: true });
    expect((await name.boundingBox())!.height).toBeGreaterThanOrEqual(12);
    await shot(phone, "Automation On A Phone");

    // Tapping the trigger brings its settings up on screen.
    await trigger.tap();
    const sheet = phone.getByRole("dialog", { name: "Trigger settings" });
    await expect(sheet).toBeVisible();
    // Once it has slid up, all of it is on screen.
    await expect
      .poll(async () => {
        const box = (await sheet.boundingBox())!;
        return box.y >= 0 && box.y + box.height <= 844 + 1;
      })
      .toBe(true);
    await expect(sheet.getByText("Run by itself", { exact: false }).first()).toBeVisible();
    await shot(phone, "Trigger Settings On A Phone");
    await sheet.getByRole("button", { name: "Done" }).tap();
    await expect(sheet).toBeHidden();

    // The step after it is in view too; its settings come up the same way.
    const next = phone.locator(".react-flow__node-step").first();
    await expect(next).toBeInViewport();
    await next.tap();
    const stepSheet = phone.getByRole("dialog", { name: "Step settings" });
    await expect(stepSheet).toBeVisible();
    // The step's whole name reads as the sheet's heading.
    const stepName = stepSheet.getByRole("heading", { name: "Chapters and show notes" });
    await expect(stepName).toBeVisible();
    // Long names wrap rather than being cut off.
    expect(await stepName.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(stepSheet.getByRole("button", { name: "Remove step" })).toBeInViewport();
    await shot(phone, "Step Settings On A Phone");
    // Closed, the step is let go and the canvas is back.
    await phone.keyboard.press("Escape");
    await expect(stepSheet).toBeHidden();
    await expect(phone.locator(".react-flow__node.selected")).toHaveCount(0);

    // Nothing is drawn over the page: whatever sits at the middle of each control's spot
    // is that control.
    const covered = await phone.evaluate(() =>
      [...document.querySelectorAll("main button, main a, main [role=tab]")]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          if (r.width < 4 || r.height < 4 || r.bottom <= 0 || r.top >= innerHeight) return false;
          // A disabled control takes no taps, so the point test passes through it.
          if (getComputedStyle(el).pointerEvents === "none") return false;
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return hit !== null && !el.contains(hit) && !hit.closest(".react-flow");
        })
        .map((el) => (el as HTMLElement).innerText || el.getAttribute("aria-label")),
    );
    expect(covered).toEqual([]);
    await context.close();
  },
);
