import { expect, test } from "./test";

// Best Moments in a real browser against a real local backend, the stand-in toolkit and
// the agent server, with the model's answer played back from a real one (recorded with
// RECORD_AGENT=1; packages/agent/fixtures/recorded): each clip shows its virality score
// and what it is made of, highest first, and can be put in the order the words are said.

const stamp = Date.now().toString(36);
const TOOLKIT = "http://127.0.0.1:8767";
const FILES = "http://127.0.0.1:8766";
// Set to a folder to keep screenshots, as sent with the pull request.
const SHOTS = process.env.VIRALITY_SHOTS;

test("each clip Best Moments picks shows its virality score, highest first", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Rae Kim");
  await page.locator("#email").fill(`rae.virality.${stamp}@example.test`);
  await page.locator("#password").fill("virality-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Kim Talks");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your own toolkit", { exact: true })).toBeVisible();

  await page.goto("/automations");
  await page
    .getByLabel("Automation file to import")
    .setInputFiles("e2e/fixtures/best-moments.automation.json");
  await expect(page).toHaveURL(/\/automations\/.+/);
  await page.getByRole("switch").first().click();
  await expect(page.getByRole("switch").first()).toBeChecked();
  await page.locator(".react-flow__node-trigger").click();
  const address = await page.locator("#trigger-address").inputValue();

  const started = await fetch(address, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ file_url: `${FILES}/pricing-talk.webm` }),
  });
  expect(started.status).toBe(202);

  await page.getByRole("tab", { name: /Runs/ }).click();
  await expect(page.getByRole("tabpanel").getByText("Done", { exact: true })).toBeVisible({
    timeout: 120_000,
  });
  const runLink = page.getByRole("link", { name: /^Open the run from/ }).first();
  await page.goto((await runLink.getAttribute("href"))!);
  await expect(page).toHaveURL(/\/runs\//);

  const picks = page.getByRole("region", { name: "Best Moments" });
  const scores = picks.getByRole("img", { name: /^Virality score \d+ out of 99$/ });
  await expect(scores).toHaveCount(2, { timeout: 30_000 });
  // The model's third pick ran past the 15-second limit, so two clips are kept.
  await expect(picks.getByText(/highest virality score first/)).toBeVisible();
  await expect(picks.getByText(/1 came out too long or too short/)).toBeVisible();
  await expect(picks.getByRole("listitem", { name: /^Hook \d+ out of 10$/ }).first()).toBeVisible();
  const values = async () =>
    (await scores.evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")))).map(
      (label) => Number(/(\d+) out/.exec(label ?? "")?.[1]),
    );
  const byScore = await values();
  expect([...byScore].sort((a, b) => b - a)).toEqual(byScore);
  await expect(picks.locator("video")).toHaveCount(2);
  if (SHOTS) {
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 30_000 });
    await picks.screenshot({ path: `${SHOTS}/Clips By Virality Score.png` });
  }

  // In the order they are said, each keeping its own score.
  await picks.getByRole("button", { name: "Video order" }).click();
  await expect(picks.getByText(/in the order they are said/)).toBeVisible();
  const starts = await picks.getByText(/^\d+:\d\d to \d+:\d\d · /).evaluateAll((all) =>
    all.map((one) => {
      const [m, s] = (one.textContent ?? "").split(" ")[0].split(":").map(Number);
      return m * 60 + s;
    }),
  );
  expect([...starts].sort((a, b) => a - b)).toEqual(starts);
  expect((await values()).sort()).toEqual([...byScore].sort());
  if (SHOTS) await picks.screenshot({ path: `${SHOTS}/Clips In Video Order.png` });
});
