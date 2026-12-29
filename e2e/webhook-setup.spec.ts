import { CUSTOMER_TYPES, setUpAs, tagsFor } from "./customer-types";
import { makeFromTemplate } from "./templates";
import { expect, type Page, test } from "./test";

// An automation builder finds how to call an automation from another app: the Webhook
// trigger shows an example call and sends a test call while the automation is off, and
// the Agent page and Get Help point to the AI Apps (MCP) page and the docs.

const builder = CUSTOMER_TYPES.find((type) => type.id === "builder")!;
const SHOTS = process.env.SHOTS_DIR;

test.use({ deviceScaleFactor: 2 });

async function pickStep(page: Page, title: string) {
  await page.getByLabel("Search steps").fill(title);
  await page
    .getByRole("complementary", { name: "Steps you can add" })
    .getByRole("button", { name: title, exact: true })
    .click();
  // Turned off, it finishes at once, so the run needs no toolkit.
  await page.getByRole("switch", { name: "Turn this step off" }).click();
}

test(
  "an automation builder tests a webhook call while the automation is off",
  { tag: tagsFor(builder) },
  async ({ page }) => {
    await setUpAs(page, builder);

    await page.goto("/automations");
    await page.getByRole("link", { name: "New automation", exact: true }).click();
    await page.getByRole("button", { name: "Empty canvas" }).first().click();
    await makeFromTemplate(page, "From n8n");
    await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
    await page.getByLabel("Automation name").fill("From n8n");
    await page.getByRole("button", { name: "Add step" }).click();
    await pickStep(page, "Caption video");

    await page.locator(".react-flow__node-trigger").first().click();
    const panel = page.getByRole("complementary", { name: "Settings for this step" });
    await panel.getByRole("combobox", { name: "What starts it" }).click();
    await page.getByRole("option", { name: "Webhook", exact: true }).click();
    await expect(panel.getByText(/curl -X POST/)).toBeVisible();
    await expect(panel.getByText(/HTTP Request node/)).toBeVisible();
    await expect(panel.getByRole("link", { name: /through MCP/ })).toHaveAttribute(
      "href",
      "/settings/integrations?tab=ai-apps",
    );
    await expect(page.locator("[data-save-status]")).toHaveText("Saved");

    // The automation is off, and the test call still starts a run.
    await panel.getByRole("button", { name: "Send test call" }).click();
    const seeRun = panel.getByRole("link", { name: "See the test run" });
    await expect(seeRun).toBeVisible({ timeout: 30_000 });
    if (SHOTS)
      await page.screenshot({ path: `${SHOTS}/Webhook Trigger Example And Test Call.png` });
    await seeRun.click();
    await expect(page).toHaveURL(/\/runs\/[a-z0-9]+$/, { timeout: 30_000 });

    // The Agent page points to the AI Apps page.
    await page.goto("/agent");
    await page.getByRole("link", { name: "Connect AI Apps" }).click();
    await expect(page).toHaveURL(/\/settings\/integrations\?tab=ai-apps$/);
    await page.getByRole("tab", { name: "Codex" }).click();
    await expect(page.getByText(/codex mcp add/)).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/AI Apps Codex.png` });

    // Get Help links the docs and the API reference.
    await page.goto("/help");
    const docs = page.getByRole("link", { name: "Read the Docs" });
    await expect(docs).toHaveAttribute("href", /github\.com\/hamchowderr\/takewon/);
    await expect(page.getByRole("link", { name: "Webhook Reference" })).toHaveAttribute(
      "href",
      /docs\/webhooks\.md$/,
    );
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Get Help Docs.png`, fullPage: true });
  },
);
