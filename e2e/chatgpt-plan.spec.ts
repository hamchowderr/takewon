import { expect, test } from "./test";

// Signing in with ChatGPT on a self-hosted copy, in a real browser against a real backend
// and the ChatGPT stand-in (e2e/chatgpt-stand-in.mjs): Continue with ChatGPT opens the
// sign-in, it sends the tab to 127.0.0.1 where nothing answers, the address is pasted back,
// and a model of the plan is then picked under Setup. Then signing out.

const TOOLKIT = "http://127.0.0.1:8767";
const stamp = Date.now().toString(36);
const SHOTS = process.env.SHOTS;

test("an owner signs in with ChatGPT and runs the agent on a plan model", async ({
  page,
  context,
}) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Rosa Diaz");
  await page.locator("#email").fill(`rosa.plan.${stamp}@example.test`);
  await page.locator("#password").fill("chatgpt-plan-e2e-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Harbour Light");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill(TOOLKIT);
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  await page.goto("/settings/agent?tab=chatgpt");
  await expect(page.getByRole("button", { name: "Continue with ChatGPT" })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1 Continue With ChatGPT.png` });

  // Nothing listens on 127.0.0.1:1477, as on a server copy: the tab can't load the address
  // the sign-in sends it to, and the person copies it from the address bar.
  const [landing] = await Promise.all([
    context.waitForEvent("request", (request) =>
      request.url().startsWith("http://127.0.0.1:1477/auth/callback?"),
    ),
    page.getByRole("button", { name: "Continue with ChatGPT" }).click(),
  ]);
  const landed = landing.url();
  expect(landed).toContain("client_id=oaiapp_stand_in");
  for (const other of context.pages()) if (other !== page) await other.close();

  const field = page.getByLabel("Then Paste the Address");
  await field.fill(landed);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2 Paste The Address.png` });
  await page.getByRole("button", { name: "Finish" }).click();

  await expect(page.getByText("You're using your ChatGPT plan")).toBeVisible();
  await expect(page.getByText("Signed in as rosa@harbour.test")).toBeVisible();
  await expect(page.getByText("GPT-6.2, GPT-6.1")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3 Signed In With ChatGPT.png` });
  await page.getByRole("button", { name: "Got it" }).click();

  // The plan's models are offered under Setup.
  await page.getByRole("tab", { name: "Setup" }).click();
  await page.getByRole("combobox", { name: "Model" }).click();
  await page.getByRole("option", { name: "GPT-6.2 (ChatGPT plan)" }).click();
  await expect(
    page.getByText("Runs on your ChatGPT plan and counts toward its usage limits."),
  ).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/4 Plan Model Under Setup.png` });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Agent settings saved.")).toBeVisible();

  // Signing out takes the plan model away again.
  await page.getByRole("tab", { name: "Your ChatGPT Plan" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Continue with ChatGPT" })).toBeVisible();
  await page.getByRole("tab", { name: "Setup" }).click();
  await expect(page.getByRole("combobox", { name: "Model" })).toHaveText("Default");
});
