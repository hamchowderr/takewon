import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { expect, test } from "./test";

// A coach looking for the agent's chat finds it: the button in the bar along the top says
// Chat, and the Agent page (its settings) opens the chat instead of leaving the
// Instructions box as the only place to type.

const coach = CUSTOMER_TYPES.find((type) => type.id === "coach")!;
const SHOTS = process.env.SHOTS_DIR;

test.use({ deviceScaleFactor: 2 });

test(
  "a coach finds the agent chat from the bar and the Agent page",
  { tag: tagsFor(coach) },
  async ({ page }) => {
    await setUpAs(page, coach);
    await page.goto("/agent");
    await expect(page.getByRole("heading", { name: "Agent", level: 1 })).toBeVisible();

    const chatButton = page.locator("header").getByRole("button", { name: "Open the agent chat" });
    await expect(chatButton).toHaveText(/Chat/);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Agent Page With Chat Button.png` });

    // The Agent page's own button opens the chat beside it.
    await page.getByRole("button", { name: "Open Chat" }).click();
    const agent = page.getByRole("complementary", { name: "Agent" });
    await expect(agent).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Agent Chat Opened From Agent Page.png` });
    await agent.getByRole("button", { name: /Close the agent/ }).click();
    await expect(chatButton).toBeVisible();

    // So does the line over the Instructions.
    await page.getByRole("button", { name: "open the chat" }).click();
    await expect(agent).toBeVisible();
    await agent.getByRole("button", { name: /Close the agent/ }).click();

    // On a phone the bar keeps the robot, still named for what it opens.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(chatButton).toBeVisible();
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth > innerWidth + 1)).toBe(
      false,
    );
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Agent Page Phone.png` });
  },
);
