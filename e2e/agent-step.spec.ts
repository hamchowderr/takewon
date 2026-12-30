import { expect, type Page, test } from "./test";
import { makeFromTemplate } from "./templates";

// The Agent step on the canvas, in a real browser against a real backend: it is in the
// step list, its panel takes a job, rules and an answer with fields, the canvas box says
// what it answers with, and everything is still there after saving and reloading.

const stamp = Date.now().toString(36);
// SHOTS=<folder> keeps screenshots of the panel for review.
const SHOTS = process.env.SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test("sets up an Agent step that answers in fields", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Rae Kim");
  await page.locator("#email").fill(`rae.agent-step.${stamp}@example.test`);
  await page.locator("#password").fill("agent-step-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Kim Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });

  await page.goto("/automations");
  await page.getByRole("link", { name: "New automation", exact: true }).click();
  await page.getByRole("button", { name: "Empty canvas" }).first().click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  await page.getByLabel("Automation name").fill("LinkedIn Post From A Talk");

  await page.getByRole("button", { name: "Add step" }).click();
  await page.getByLabel("Search steps").fill("Agent");
  await page
    .getByRole("complementary", { name: "Steps you can add" })
    .getByRole("button", { name: "Agent", exact: true })
    .click();

  const panel = page.getByRole("complementary", { name: "Settings for this step" });
  const box = page.locator(".react-flow__node").filter({ hasText: "Agent" });
  await expect(box).toContainText("Needs settings");
  await panel
    .getByRole("textbox", { name: "Prompt" })
    .fill(
      "From the clips that reach this step, pick the one that fits LinkedIn best and write its post.",
    );
  await panel
    .getByRole("textbox", { name: "Rules for This Step" })
    .fill("Never pick a clip under 20 seconds. Keep the post under 150 words.");
  await expect(box).toContainText("Answers in text");
  await shot(page, "agent-step-text");

  // Insert Data puts a placeholder in, and the prompt reads back in plain words.
  await panel.getByRole("button", { name: "Insert Data" }).click();
  await expect(panel.getByText(/Values show here once the automation has run/)).toBeVisible();
  await panel.getByRole("textbox", { name: "Prompt" }).press("End");
  await panel.getByRole("button", { name: "Who It Is For" }).click();
  await expect(panel.getByRole("textbox", { name: "Prompt" })).toHaveValue(/\{\{client\.name\}\}$/);
  await expect(panel.getByText(/It reads: .*\[Who It Is For\]/)).toBeVisible();
  await shot(page, "agent-step-insert");
  await panel.getByRole("button", { name: "Insert Data" }).click();

  await panel.getByRole("radio", { name: "Fields" }).click();
  await panel.getByRole("textbox", { name: "Field 1 name" }).fill("Post");
  await expect(panel.getByText(/needs a name in lowercase letters/)).toBeVisible();
  await panel.getByRole("textbox", { name: "Field 1 name" }).fill("post");
  await panel
    .getByRole("textbox", { name: "Field 1 description" })
    .fill("The post, under 150 words");
  await panel.getByRole("button", { name: "Add Field" }).click();
  await panel.getByRole("textbox", { name: "Field 2 name" }).fill("why");
  await panel
    .getByRole("textbox", { name: "Field 2 description" })
    .fill("Why this clip, in a sentence");
  await expect(panel.getByText(/use its answers: post and why/)).toBeVisible();
  await expect(box).toContainText("Answers in 2 fields");
  await shot(page, "agent-step-fields");

  // It can remember between runs of this automation; off until switched on.
  const memory = panel.getByRole("switch", { name: "Remember Between Runs" });
  await expect(memory).not.toBeChecked();
  await memory.click();
  await expect(memory).toBeChecked();
  await memory.scrollIntoViewIfNeeded();
  await shot(page, "agent-step-memory");

  // The canvas shows what the agent uses under its box, like n8n; each opens its setting.
  const parts = page.getByRole("list", { name: "What this agent uses" });
  await expect(parts.getByRole("button", { name: /^Model:/ })).toBeVisible();
  await expect(
    parts.getByRole("button", { name: /^Memory: Remembers between runs/ }),
  ).toBeVisible();
  await expect(parts.getByRole("button", { name: /^Tool: No tools yet/ })).toBeVisible();
  await parts.getByRole("button", { name: /^Model:/ }).click();
  await expect(panel.getByRole("combobox", { name: "Fallback Model" })).toBeFocused();

  // A step becomes a tool the agent may run; the agent decides where the trim starts.
  await panel.getByRole("button", { name: "Add Tool" }).click();
  await page.getByPlaceholder("Find a step").fill("Trim video");
  await page.getByRole("option", { name: "Trim video" }).click();
  await expect(panel.getByRole("textbox", { name: "Name the Agent Sees" })).toHaveValue(
    "trim_video",
  );
  await panel.getByRole("button", { name: /More Settings/ }).click();
  await panel
    .getByRole("radiogroup", { name: /^Start/ })
    .getByRole("radio", { name: "Agent Decides" })
    .click();
  await expect(panel.getByText(/The agent decides Start\./)).toBeVisible();
  // Each use waits for a person to approve it.
  await panel.getByRole("switch", { name: "Ask a Person First" }).click();
  await expect(panel.getByRole("switch", { name: "Ask a Person First" })).toBeChecked();
  await panel.getByRole("textbox", { name: "Name the Agent Sees" }).scrollIntoViewIfNeeded();
  await shot(page, "agent-step-tool");
  await expect(parts.getByRole("button", { name: /^Trim video:/ })).toBeVisible();
  // Each part hangs from its labelled point on the Agent box by a dashed curve, as in n8n.
  const agentBox = page.locator("[data-node]").filter({ has: parts });
  await expect(agentBox.locator("path[data-part-line]")).toHaveCount(3);
  await expect(agentBox.getByText("Tools", { exact: true })).toBeVisible();
  await shot(page, "agent-step-parts");
  // Pointing at a part darkens its line.
  const trimLine = agentBox.locator('[data-part-line="tool-0"]');
  const resting = await trimLine.getAttribute("stroke");
  await parts.getByRole("button", { name: /^Trim video:/ }).hover();
  await expect(trimLine).not.toHaveAttribute("stroke", resting ?? "");
  await shot(page, "agent-step-part-pointed");
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.mouse.move(0, 0);
  // Let the change of look finish fading before the picture.
  if (SHOTS) await page.waitForTimeout(800);
  await shot(page, "agent-step-parts-dark");
  await page.evaluate(() => document.documentElement.classList.remove("dark"));
  await panel.getByRole("switch", { name: "Ask a Person First" }).scrollIntoViewIfNeeded();
  await shot(page, "agent-step-ask-first");

  // The editor saves by itself a moment after each change.
  await expect(page.locator("[data-save-status]")).toHaveText("Saved");
  await page.reload();
  await expect(box).toContainText("Answers in 2 fields", { timeout: 30_000 });
  await box.click();
  await expect(panel.getByRole("textbox", { name: "Prompt" })).toHaveValue(
    /fits LinkedIn best.*\{\{client\.name\}\}/s,
  );
  await expect(panel.getByRole("textbox", { name: "Field 2 name" })).toHaveValue("why");
  await expect(panel.getByRole("switch", { name: "Remember Between Runs" })).toBeChecked();
  await expect(panel.getByRole("button", { name: /Trim video/ })).toContainText(
    "The agent decides Start.",
  );
  await panel.getByRole("button", { name: /Trim video/ }).click();
  await expect(panel.getByRole("switch", { name: "Ask a Person First" })).toBeChecked();

  // On a phone the panel stacks its two settings and nothing runs off the screen.
  await page.setViewportSize({ width: 402, height: 874 });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(402);
  await shot(page, "agent-step-phone");
});

test("tests an Agent step on a Library file", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Ines Duarte");
  await page.locator("#email").fill(`ines.agent-test.${stamp}@example.test`);
  await page.locator("#password").fill("agent-test-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Duarte Talks");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });

  // The toolkit stand-in holds the Library's files.
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill("http://127.0.0.1:8767");
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  await page.goto("/library");
  await page.getByLabel("Choose files to upload").setInputFiles("e2e/fixtures/clip.webm");
  await expect(page.getByLabel(/^Open V\d+ clip$/)).toBeVisible({ timeout: 30_000 });

  await page.goto("/automations");
  await page.getByRole("link", { name: "New automation", exact: true }).click();
  await page.getByRole("button", { name: "Empty canvas" }).first().click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  await page.getByRole("button", { name: "Add step" }).click();
  await page.getByLabel("Search steps").fill("Agent");
  await page
    .getByRole("complementary", { name: "Steps you can add" })
    .getByRole("button", { name: "Agent", exact: true })
    .click();

  const panel = page.getByRole("complementary", { name: "Settings for this step" });
  await panel
    .getByRole("textbox", { name: "Prompt" })
    .fill("AGENT STEP TEST: write a post for the clip");
  await panel.getByRole("radio", { name: "Fields" }).click();
  await panel.getByRole("textbox", { name: "Field 1 name" }).fill("post");
  await panel.getByRole("textbox", { name: "Field 1 description" }).fill("The LinkedIn post");
  await panel.getByRole("button", { name: "Add Field" }).click();
  await panel.getByRole("textbox", { name: "Field 2 name" }).fill("score");
  await panel.getByRole("textbox", { name: "Field 2 description" }).fill("How strong, 1 to 10");

  const testing = panel.getByRole("region", { name: "Test this step" });
  await expect(testing).toContainText("Nothing is sent out of takewon and nobody is asked.");
  await testing.getByRole("button", { name: "Test" }).click();
  const dialog = page.getByRole("dialog", { name: "Test this step on one file" });
  await dialog.getByRole("button", { name: /clip/ }).first().click();

  // The test runs just this step on the chosen file. The browser tests replay only
  // recorded model answers, so what the agent answers is checked in step-test.test.tsx
  // and convex/agent/agentStep.test.ts.
  await expect(testing).toContainText("On clip.webm", { timeout: 30_000 });
  await expect(testing.getByRole("link", { name: "Open the test run" })).toBeVisible();
  await testing.scrollIntoViewIfNeeded();
  await shot(page, "agent-step-test");
});

test("tests an Agent step with what a past run made before it", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Tomas Berg");
  await page.locator("#email").fill(`tomas.agent-past.${stamp}@example.test`);
  await page.locator("#password").fill("agent-past-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Berg Audio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });

  // A step that is off finishes at once, so the run reaches the Agent step without a toolkit.
  await page.goto("/automations/new");
  await page.getByRole("button", { name: "Empty canvas" }).first().click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  const editorUrl = page.url();
  const steps = page.getByRole("complementary", { name: "Steps you can add" });
  await page.getByRole("button", { name: "Add step" }).click();
  await page.getByLabel("Search steps").fill("Caption video");
  await steps.getByRole("button", { name: "Caption video", exact: true }).click();
  await page.getByRole("switch", { name: "Turn this step off" }).click();
  await page.getByRole("button", { name: "Add step" }).click();
  await page.getByLabel("Search steps").fill("Agent");
  await steps.getByRole("button", { name: "Agent", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "Settings for this step" });
  await panel.getByRole("textbox", { name: "Prompt" }).fill("Write a post for the captioned clip.");
  // The editor saves by itself a moment after each change.
  await expect(page.locator("[data-save-status]")).toHaveText("Saved");

  await page.getByRole("button", { name: "Run now" }).click();
  await page.getByRole("button", { name: "Run without a file" }).click();
  await expect(page).toHaveURL(/\/runs\/[a-z0-9]+$/, { timeout: 30_000 });
  await expect(page.getByText(/^(Done|Failed)$/).first()).toBeVisible({ timeout: 30_000 });

  await page.goto(editorUrl);
  await page.locator(".react-flow__node").filter({ hasText: "Agent" }).click();
  const testing = panel.getByRole("region", { name: "Test this step" });
  await expect(testing).toContainText("with what a past run made before it");
  await testing.getByRole("button", { name: "Use a Past Run" }).click();
  const dialog = page.getByRole("dialog", { name: "Test this step with a past run" });
  await expect(dialog.getByRole("list", { name: "Past runs" })).toContainText("With no file");
  await shot(page, "agent-step-past-run");
  await dialog.getByRole("button", { name: /With no file/ }).click();
  await expect(dialog).toBeHidden();
  await expect(testing).toContainText("With no file, with what a past run made before it", {
    timeout: 30_000,
  });
  await expect(testing.getByRole("link", { name: "Open the test run" })).toBeVisible();
  await testing.scrollIntoViewIfNeeded();
  await shot(page, "agent-step-past-run-result");
});

test("an Agent step set to once per file shows each file on the run page", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Noor Haddad");
  await page.locator("#email").fill(`noor.agent-files.${stamp}@example.test`);
  await page.locator("#password").fill("agent-files-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Haddad Clips");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });

  await page.goto("/automations");
  await page
    .getByLabel("Automation file to import")
    .setInputFiles("e2e/fixtures/agent-per-file.automation.json");
  await expect(page).toHaveURL(/\/automations\/.+/);
  // Once per File is what the step does when nothing else is chosen.
  await page.locator(".react-flow__node").filter({ hasText: "Describe each clip" }).click();
  const panel = page.getByRole("complementary", { name: "Settings for this step" });
  await expect(panel.getByRole("radio", { name: "Once per File" })).toBeChecked();
  await shot(page, "agent-step-files-setting");

  await page.getByRole("switch").first().click();
  await expect(page.getByRole("switch").first()).toBeChecked();
  await page.locator(".react-flow__node-trigger").click();
  const hook = await page.locator("#trigger-address").inputValue();
  const files = ["episode-21.webm", "episode-22.webm"].map(
    (name) => `http://127.0.0.1:8766/${name}`,
  );
  const started = await fetch(hook, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ files }),
  });
  expect(started.status).toBe(202);
  const { run_id: runId } = (await started.json()) as { run_id: string };

  await page.goto(`${new URL(page.url()).pathname}/runs/${runId}`);
  const each = page.getByRole("region", { name: "Each file" });
  await expect(each.getByRole("listitem")).toHaveCount(2, { timeout: 60_000 });
  await expect(each).toContainText("episode-21.webm");
  await expect(each).toContainText("episode-22.webm");
  // The browser tests replay only recorded model answers, so what each file's answer is
  // is checked in convex/agent/agentStep.test.ts; here each file is worked on as its own.
  await expect(each.locator("[data-agent-file]")).toHaveCount(2);
  await expect(page.getByText(/Answered for 0 of 2 files so far\./)).toBeVisible();
  await each.scrollIntoViewIfNeeded();
  await shot(page, "agent-step-each-file");

  // Each file keeps what the agent did: here, the calls the replayed model could not answer.
  // Pin one file's row: the other row's history can appear later and would shift a .first().
  const history = each
    .getByRole("listitem")
    .filter({ hasText: "episode-21.webm" })
    .getByRole("region", { name: "What the agent did" });
  await expect(history).toBeVisible({ timeout: 60_000 });
  await expect(history).toContainText("call to the agent");
  await history.getByText("Show what the agent did").click();
  await expect(history.locator('[data-agent-entry="failed"]').first()).toContainText(
    "No answer from the agent",
  );
  await history.scrollIntoViewIfNeeded();
  await shot(page, "agent-step-history");
});
