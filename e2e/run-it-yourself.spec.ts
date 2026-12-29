import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { expect, test } from "./test";

// Someone who edits with AI at home wants to know whether takewon can run on their own
// machine, and under what licence: the label under the team name explains itself, and Get
// Help says it plainly, both linking the self-hosting guide and the licence.

const selfHoster = CUSTOMER_TYPES.find((type) => type.id === "selfhost")!;
const SHOTS = process.env.SHOTS_DIR;

test.use({ deviceScaleFactor: 2 });

test(
  "the team menu and Get Help point to running takewon yourself and the licence",
  { tag: tagsFor(selfHoster) },
  async ({ page }) => {
    await setUpAs(page, selfHoster);
    await page.goto("/");
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: `${selfHoster.team}, switch team` }).click();
    const note = page.getByRole("group", { name: /^(Hosted|Self-hosted)$/ });
    await expect(note).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /Running takewon Yourself/ })).toHaveAttribute(
      "href",
      /docs\/self-hosting\.md$/,
    );
    await expect(page.getByRole("menuitem", { name: /The Licence/ })).toHaveAttribute(
      "href",
      /docs\/licensing\.md$/,
    );
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Team Menu Edition Note.png` });
    await page.keyboard.press("Escape");

    await page.goto("/help");
    const section = page.getByRole("region", { name: "Running takewon Yourself" });
    await section.scrollIntoViewIfNeeded();
    await expect(section.getByRole("link", { name: /Self-Hosting Guide/ })).toBeVisible();
    await expect(section.getByRole("link", { name: /The Licence/ })).toBeVisible();
    if (SHOTS) await section.screenshot({ path: `${SHOTS}/Get Help Running takewon Yourself.png` });

    await page.setViewportSize({ width: 390, height: 844 });
    await section.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth > innerWidth + 1)).toBe(
      false,
    );
    if (SHOTS) {
      await section.screenshot({ path: `${SHOTS}/Get Help Running takewon Yourself Phone.png` });
    }
  },
);
