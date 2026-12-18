import fs from "node:fs";

import { expect, test } from "./test";

// The style setup in a real browser: a team reads its website, looks at the style board,
// changes the main colour and the captions, and saves it as its brand. A pasted guide and
// the four questions reach the same board. The website is a stand-in page
// (e2e/stand-ins.mjs) the local backend fetches like any other site.

const stamp = Date.now().toString(36);
const SHOTS = process.env.STYLE_SHOTS;
const SITE = "http://127.0.0.1:8766/stand-in/site";

test("a website becomes a style board the team saves as its brand", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Rae Okafor");
  await page.locator("#email").fill(`style.${stamp}@example.test`);
  await page.locator("#password").fill("style-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Okafor Ads");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });

  // The team's brand kit points to it.
  await page.goto("/brand/team");
  await page.getByRole("link", { name: "Set up my style" }).click();
  await expect(page).toHaveURL(/\/brand\/style-setup$/);
  await expect(page.getByRole("heading", { level: 1, name: "Style Setup" })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Style Setup Start.png` });

  await page.getByRole("textbox", { name: "Your website" }).fill(SITE);
  await page.getByRole("button", { name: "Read my website" }).click();
  const colours = page.getByLabel("Colours");
  await expect(colours.getByRole("textbox", { name: "Main colour value" })).toHaveValue("#E4572E", {
    timeout: 30_000,
  });
  await expect(colours.getByText("From your website")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Heading font" })).toHaveValue("Oswald");
  await expect(page.getByRole("textbox", { name: "Body font" })).toHaveValue("Lato");
  await expect(page.getByLabel("Title card")).toContainText("Okafor Ads");
  await expect(page.getByText("@okaforads").first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Style Board.png`, fullPage: true });

  await colours.getByRole("textbox", { name: "Main colour value" }).fill("#5B3DF5");
  await page.getByRole("radio", { name: "One word" }).click();
  await page.getByRole("button", { name: "Use this style" }).click();
  await expect(page.getByRole("link", { name: "See it in your brand kit" })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Style Saved.png` });

  // The team's brand kit now carries the board's colour and font.
  await page.getByRole("link", { name: "See it in your brand kit" }).click();
  await expect(page).toHaveURL(/\/brand\/team$/);
  await expect(page.locator('input[value="#5B3DF5"]').first()).toBeAttached();
  await expect(page.locator('input[value="Lato"]').first()).toBeAttached();
});

test("a pasted guide and the four questions reach the same board", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Dev Patel");
  await page.locator("#email").fill(`guide.${stamp}@example.test`);
  await page.locator("#password").fill("style-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Patel Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });

  await page.goto("/brand/style-setup");
  await page.getByRole("radio", { name: "Brand guide" }).click();
  await page
    .getByRole("textbox", { name: "Your brand guide" })
    .fill(
      [
        "---",
        "name: Patel Studio",
        "colors:",
        '  primary: "#0f9d58"',
        '  ink: "#0b0b12"',
        "typography:",
        "  display: { fontFamily: Archivo }",
        "  body: { fontFamily: Geist }",
        "---",
      ].join("\n"),
    );
  await page.getByRole("button", { name: "Read my guide" }).click();
  await expect(page.getByRole("textbox", { name: "Heading font" })).toHaveValue("Archivo");
  await expect(page.getByRole("textbox", { name: "Main colour value" })).toHaveValue("#0F9D58");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Style Board From Guide.png`, fullPage: true });

  await page.getByRole("button", { name: "Start again" }).click();
  await page.getByRole("radio", { name: "Four questions" }).click();
  // Pointing at an answer plays what it looks like beside the questions.
  await page.getByRole("radio", { name: /Playful/ }).hover();
  await expect(page.getByRole("figure")).toHaveAttribute(
    "data-example",
    "/examples/motion/preset-hand-drawn.mp4",
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Four Questions Pointing At Playful.png` });
  await page.getByRole("radio", { name: /One word at a time/ }).hover();
  await expect(page.getByRole("figure")).toHaveAttribute("data-example", "live");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Four Questions Pointing At One Word.png` });
  await page.getByRole("radio", { name: /Bold and loud/ }).click();
  await page.getByRole("radio", { name: /^Fast/ }).click();
  await page.getByRole("textbox", { name: "What is your main colour?" }).fill("#E4572E");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Four Questions.png`, fullPage: true });
  await page.getByRole("button", { name: "Show my style board" }).click();
  await expect(page.getByText("Bold Hook, busy")).toBeVisible();
  await expect(page.getByText("From your answers").first()).toBeVisible();
});

test("example videos are studied and make the board", async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("/sign-up");
  await page.locator("#name").fill("Ana Ruiz");
  await page.locator("#email").fill(`examples.${stamp}@example.test`);
  await page.locator("#password").fill("style-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Ruiz Media");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill("http://127.0.0.1:8767");
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  // The agent's answer is played back from a recording made on this clip under this name
  // (packages/agent/fixtures/recorded), as in e2e/looks.spec.ts.
  await page.goto("/library");
  await page.getByLabel("Choose files to upload").setInputFiles({
    name: "Crew interview reel.webm",
    mimeType: "video/webm",
    buffer: fs.readFileSync("e2e/fixtures/clip.webm"),
  });
  await expect(page.getByLabel(/^Open V\d+ Crew interview reel$/)).toBeVisible({
    timeout: 120_000,
  });

  await page.goto("/brand/style-setup");
  await page.getByRole("radio", { name: "Example videos" }).click();
  await page.getByRole("checkbox", { name: "Crew interview reel.webm" }).click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Example Videos.png`, fullPage: true });
  // The video's size is read just after it goes up; until then the study says to wait.
  // A short clip can be studied before the next check, so the board counts as started too.
  const studying = page.getByRole("status", { name: "Studying your videos" });
  const colours = page.getByLabel("Colours");
  await expect(async () => {
    const study = page.getByRole("button", { name: "Study my videos" });
    if (await study.isVisible()) await study.click();
    await expect(studying.or(colours)).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 60_000 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Studying Example Videos.png` });
  await expect(colours).toBeVisible({ timeout: 180_000 });
  // The clip has no captions or grade, and no cuts in its 6 seconds: a medium pace, the one
  // thing it sets.
  await expect(page.getByText("From your example videos").first()).toBeVisible();
  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/Style Board From Example Videos.png`, fullPage: true });
  }
});
