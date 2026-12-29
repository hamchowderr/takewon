import { expect, pick, test } from "./test";

// An Approval step the client decides, in a real browser against a real backend: the
// owner sets an automation For a client, lets the client approve, and starts a run; the
// client finds it in their portal, approves it there, and the run carries on.

const TOOLKIT = "http://127.0.0.1:8767";
const FILES = "http://127.0.0.1:8766";
const stamp = Date.now().toString(36);
const SHOTS = process.env.APPROVAL_SHOTS;

test.use(SHOTS ? { deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } } : {});

test("the client approves from their portal and the run carries on", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await page.goto("/sign-up");
  await page.locator("#name").fill("Noa Fischer");
  await page.locator("#email").fill(`noa.approve.${stamp}@example.test`);
  await page.locator("#password").fill("client-approval-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Fischer Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  // A client with a portal.
  await page.goto("/clients");
  await page.getByLabel("Client name", { exact: true }).fill("Acme Studio");
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page).toHaveURL(/\/clients\/[a-z0-9]+$/);
  await page.getByRole("button", { name: "Make the portal link" }).click();
  const link = await page.getByLabel("Portal link", { exact: true }).inputValue();

  // An automation for the client whose Approval step the client decides.
  await page.goto("/automations");
  await page
    .getByLabel("Automation file to import")
    .setInputFiles("e2e/fixtures/weekly-clips.automation.json");
  await expect(page).toHaveURL(/\/automations\/.+/);
  await pick(page.getByLabel("Who it's for"), "Acme Studio");
  await page.locator(".react-flow__node").filter({ hasText: "Approval" }).click();
  await expect(
    page.getByText(/approve or send it back in Slack, Discord, Microsoft Teams or Telegram/),
  ).toBeVisible();
  await page.getByRole("switch", { name: /The client approves/ }).click();
  await expect(page.getByRole("switch", { name: /The client approves/ })).toBeChecked();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/Approval Step The Client Approves.png` });
  await expect(page.locator("[data-save-status]")).toHaveText("Saved");
  await page.getByRole("switch").first().click();
  await expect(page.getByRole("switch").first()).toBeChecked();

  await page.locator(".react-flow__node-trigger").click();
  const address = await page.locator("#trigger-address").inputValue();
  const started = await fetch(address, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ file_url: `${FILES}/station-interview.webm` }),
  });
  expect(started.status).toBe(202);
  const { run_id: runId } = (await started.json()) as { run_id: string };
  const runPage = `${new URL(page.url()).pathname}/runs/${runId}`;

  // The client finds it in their portal and approves it there.
  const client = await browser.newContext();
  const portal = await client.newPage();
  await portal.goto(link);
  const waiting = portal.getByRole("region", { name: "Waiting For Your Approval" });
  await expect(async () => {
    await portal.reload();
    await expect(waiting.getByRole("button", { name: /Weekly clips/ })).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 120_000 });
  if (SHOTS) await portal.screenshot({ path: `${SHOTS}/Portal Waiting For Approval.png` });
  await waiting.getByRole("button", { name: /Weekly clips/ }).click();
  await expect(portal).toHaveURL(/\/share\/[a-f0-9]{64}\?back=/);
  await portal.getByLabel("Your name").fill("Riley Client");
  await portal.getByRole("button", { name: "Continue" }).click();
  await portal.getByRole("button", { name: "Approve" }).click();
  await expect(portal.getByText("Approved by Riley Client")).toBeVisible();
  if (SHOTS) await portal.screenshot({ path: `${SHOTS}/Client Approved In Their Portal.png` });

  // The run carried on, approved by the client.
  await page.goto(runPage);
  await expect(page.getByText("Approved by Riley Client (client).")).toBeVisible({
    timeout: 60_000,
  });
  await portal.goto(link);
  await expect(waiting).toHaveCount(0);
  await client.close();
});
