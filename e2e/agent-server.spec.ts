import { execSync } from "node:child_process";

import { type Browser, expect, type Page, test } from "./test";

// Platform Admin, Servers, in a real browser against a real backend: the operator sees
// the test agent server answering; with AGENT_URL on a dead address, two checks in a row
// call it unreachable with the reason; with the right address back, it answers again.

const PASSWORD = "agent-server-e2e-1";
const stamp = Date.now().toString(36);
const OPERATOR = `operator.${stamp}@example.test`;
const AGENT = "http://127.0.0.1:4111";
// Nothing listens on the discard port.
const DEAD = "http://127.0.0.1:9";
const SHOTS = process.env.SHOTS;

const env = (name: string, value: string) =>
  execSync(`npx convex env set ${name} ${value}`, { stdio: "ignore" });

async function signUp(browser: Browser) {
  const context = await browser.newContext({ deviceScaleFactor: SHOTS ? 2 : 1 });
  const page = await context.newPage();
  await page.goto("/sign-up");
  await page.locator("#name").fill("Chris Park");
  await page.locator("#email").fill(OPERATOR);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Agent Desk");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  return page;
}

test.describe.configure({ mode: "serial" });

let operator: Page;

test.beforeAll(async ({ browser }) => {
  operator = await signUp(browser);
  env("OPERATOR_EMAILS", OPERATOR);
  execSync(
    `npx convex run --component betterAuth adapter:updateMany '${JSON.stringify({
      input: {
        model: "user",
        where: [{ field: "email", value: OPERATOR }],
        update: { emailVerified: true },
      },
      paginationOpts: { numItems: 10, cursor: null },
    })}'`,
    { stdio: "pipe" },
  );
});

test.afterAll(async () => {
  env("AGENT_URL", AGENT);
  execSync("npx convex env remove OPERATOR_EMAILS", { stdio: "ignore" });
  await operator?.context().close();
});

const card = () => operator.getByTestId("agent-server");
const checkAgain = async () => {
  await card().getByRole("button", { name: "Check Again" }).click();
  await expect(card().getByRole("button", { name: "Check Again" })).toBeEnabled({
    timeout: 30_000,
  });
};

test("the operator finds the agent answering under Platform Admin", async () => {
  await operator.goto("/");
  await operator.getByRole("link", { name: "Servers" }).click();
  await expect(operator).toHaveURL(/\/admin\/servers$/);
  await expect(operator.getByRole("heading", { name: "Agent Server", level: 2 })).toBeVisible();
  await checkAgain();
  await expect(card().getByText("Answering")).toBeVisible();
  await expect(card().getByText(AGENT, { exact: true })).toBeVisible();
  if (SHOTS) await operator.screenshot({ path: `${SHOTS}/Agent Server Answering.png` });
});

test("a dead address is unreachable after two checks, and clears once it answers", async () => {
  env("AGENT_URL", DEAD);
  await checkAgain();
  await expect(card().getByText("Missed One Check")).toBeVisible();
  await checkAgain();
  await expect(card().getByText("Can't Be Reached")).toBeVisible();
  await expect(card().getByText(DEAD, { exact: true })).toBeVisible();
  await expect(card().getByRole("alert")).toContainText("Could not connect");
  await expect(card().getByText(/You were emailed/)).toBeVisible();
  if (SHOTS) await operator.screenshot({ path: `${SHOTS}/Agent Server Unreachable.png` });

  env("AGENT_URL", AGENT);
  await checkAgain();
  await expect(card().getByText("Answering")).toBeVisible();
  await expect(card().getByRole("alert")).toHaveCount(0);
});
