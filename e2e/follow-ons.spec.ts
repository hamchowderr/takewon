import { expect, test } from "./test";
import { makeFromTemplate } from "./templates";

// Ready-made follow-ons in a real browser against a real backend: the ready-made list shows
// them in their own category, an automation's canvas suggests the ones that go after it,
// and one click builds one wired to start when that automation finishes.

const stamp = Date.now().toString(36);
if (process.env.RECORD_VIDEO === "1") {
  test.use({
    video: { mode: "on", size: { width: 1440, height: 900 } },
    launchOptions: { slowMo: 350 },
  });
}

test("suggests what goes after an automation and builds it in one click", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Rae Kim");
  await page.locator("#email").fill(`rae.follow.${stamp}@example.test`);
  await page.locator("#password").fill("follow-ons-e2e-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Follow Shop");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible();

  // The list has them in their own category, each saying what it runs after.
  await page.goto("/automations/new");
  await page.getByRole("button", { name: /^After another automation 11$/ }).click();
  await expect(page.getByText("Runs after Lyric Video With Highlighted Words")).toBeVisible();
  await page.getByRole("button", { name: /^All 100$/ }).click();

  await page
    .getByRole("button", { name: /Lyric Video With Highlighted Words Upload a song/ })
    .click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  const lyricUrl = page.url();

  // The Chain tab suggests what goes after it, beside it on the chain.
  await page.getByRole("tab", { name: /Chain/ }).click();
  const chain = page.getByTestId("chain-canvas");
  const suggestion = chain.getByRole("article", {
    name: "Suggested: Lyric Video For Reels And Shorts",
  });
  await expect(suggestion).toBeVisible();
  await page.waitForTimeout(1000);

  // One click builds it, wired after the lyric video and already on, and it joins the chain.
  await suggestion.getByRole("button", { name: "Build Lyric Video For Reels And Shorts" }).click();
  const built = chain.getByRole("link", { name: "Lyric Video For Reels And Shorts" });
  await expect(built).toBeVisible({ timeout: 30_000 });
  await expect(suggestion).toHaveCount(0);
  await page.waitForTimeout(1000);

  await built.click();
  await expect(page).not.toHaveURL(lyricUrl, { timeout: 30_000 });
  await expect(page.getByLabel("Automation name")).toHaveValue("Lyric Video For Reels And Shorts");
  await expect(page.getByText("On", { exact: true })).toBeVisible();
  await page.locator(".react-flow__node-trigger").click();
  await expect(page.getByRole("combobox", { name: "Which automation" })).toContainText(
    "Lyric Video With Highlighted Words",
  );
  await page.waitForTimeout(1000);
});
