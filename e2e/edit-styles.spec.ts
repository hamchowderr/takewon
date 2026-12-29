import { execSync } from "node:child_process";

import { expect, type Page, test } from "./test";
import { makeFromTemplate } from "./templates";

// Edit In A Style in a real browser against a real backend: the ready-made starts with a
// style, the step's panel picks one of takewon's styles and a strength and says what the
// steps after it will do, and the canvas shows the pick.

const stamp = Date.now().toString(36);
const SHOTS = process.env.EDIT_STYLE_SHOTS;
if (process.env.RECORD_VIDEO === "1") {
  test.use({
    video: { mode: "on", size: { width: 1440, height: 900 } },
    launchOptions: { slowMo: 250 },
  });
}
const pause = (ms: number) =>
  process.env.RECORD_VIDEO === "1" ? new Promise((done) => setTimeout(done, ms)) : null;

async function signUp(page: Page, name: string, email: string, teamName: string) {
  await page.goto("/sign-up");
  await page.locator("#name").fill(name);
  await page.locator("#email").fill(email);
  await page.locator("#password").fill("edit-style-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill(teamName);
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
}

async function openStyledAutomation(page: Page) {
  await page.goto("/automations/new");
  await page.getByLabel("Find a ready-made automation").fill("edit in a style");
  await expect(page.getByText(/edited in it: the pauses cut/)).toBeVisible();
  await pause(1500);
  await page.getByText("Edit In A Style", { exact: true }).first().click();
  await makeFromTemplate(page);
  await expect(page).toHaveURL(/\/automations\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  const node = page.locator(".react-flow__node-step").filter({ hasText: "Edit In A Style" });
  await expect(node).toContainText("Keynote, Normal");
  return node;
}

test("edits every upload in a style picked from the library", async ({ page }) => {
  await signUp(page, "Noor Haddad", `noor.styles.${stamp}@example.test`, "Haddad Talks");
  const node = await openStyledAutomation(page);
  await pause(1500);

  await expect(async () => {
    await node.click();
    await expect(page.getByRole("combobox", { name: "Style" })).toBeVisible({ timeout: 2000 });
  }).toPass();
  const panel = page.getByRole("complementary", { name: "Settings for this step" });
  await expect(panel.getByRole("combobox", { name: "Style" })).toContainText("Keynote");
  await expect(panel.getByText("What the steps after this one do")).toBeVisible();
  await pause(1200);

  await panel.getByRole("combobox", { name: "Style" }).click();
  await expect(page.getByText("Sit-down", { exact: true })).toBeVisible();
  await page.getByRole("option", { name: "Boardroom" }).click();
  await expect(panel.getByText("Captions: Clean.")).toBeVisible();
  await expect(panel.getByText(/words behind the speaker/)).toBeVisible();
  await pause(1200);
  await panel.getByRole("radio", { name: "Strong" }).click();
  await expect(panel.getByText(/pauses over 0.35s/)).toBeVisible();
  await expect(node).toContainText("Boardroom, Strong");
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/Edit In A Style.png`, animations: "disabled" });
  await pause(2000);

  // The style's own page on Effects says what it does.
  await page.goto("/effects?tab=edit-styles");
  await page.getByRole("link", { name: /Boardroom/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Boardroom" })).toBeVisible();
  await expect(page.getByText(/Use it with the Edit In A Style step/)).toBeVisible();
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/Edit Style Page.png`, animations: "disabled" });
  await pause(1500);
});

test("the team picks its default edit style on the Effects page", async ({ page }) => {
  await signUp(page, "Lena Ortiz", `lena.styles.${stamp}@example.test`, "Ortiz Media");
  await page.goto("/effects?tab=edit-styles");
  const bar = page.getByRole("region", { name: "Your team's default" });
  await expect(bar).toContainText("Pick the style an Edit In A Style step uses");
  await bar.getByRole("combobox", { name: "Default style" }).click();
  await page.getByRole("option", { name: "Fireside" }).click();
  await expect(bar).toContainText("picks no style uses Fireside, Normal.");
  await bar.getByRole("radio", { name: "Light" }).click();
  await expect(bar).toContainText("Fireside, Light.");
  await expect(page.locator('[data-entry="builtin:edit_style/fireside"]')).toContainText(
    "Your team's default",
  );
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/Team Default Style.png`, animations: "disabled" });
  await pause(1500);

  // Another style's page makes it the default instead.
  await page.goto(`/effects/view?id=${encodeURIComponent("builtin:edit_style/rapid-fire")}`);
  await page.getByRole("button", { name: "Make it the team's default" }).click();
  await expect(page.getByText(/Your team's default, Normal\./)).toBeVisible();
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/Make It The Default.png`, animations: "disabled" });
});

test("the style picker fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "Ari Stone", `ari.styles.${stamp}@example.test`, "Stone Clips");
  await page.goto("/effects?tab=edit-styles");
  await expect(page.getByRole("link", { name: /Sunday Morning/ })).toBeVisible();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(390);
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/Edit Styles Phone.png`, animations: "disabled" });
});

test("an upload picks its own edit style for a step that picks none", async ({ page }) => {
  await signUp(page, "Tomas Reyes", `tomas.styles.${stamp}@example.test`, "Reyes Reels");
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill("http://127.0.0.1:8767");
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  // The ready-made's step picks Keynote; taken off, it follows each upload's style.
  const node = await openStyledAutomation(page);
  await expect(async () => {
    await node.click();
    await expect(page.getByRole("combobox", { name: "Style" })).toBeVisible({ timeout: 2000 });
  }).toPass();
  const panel = page.getByRole("complementary", { name: "Settings for this step" });
  await panel.getByRole("combobox", { name: "Style" }).click();
  await page.getByRole("option", { name: "The upload's, or your team's default" }).click();
  await expect(node).toContainText("The upload's or team's style");
  // The editor saves by itself a moment after each change.
  await expect(page.locator("[data-save-status]")).toHaveText("Saved");

  await page.goto("/library");
  const onUpload = page.getByRole("region", { name: "On this upload" });
  const style = onUpload.getByRole("combobox", { name: "Edit style" });
  await expect(style).toContainText("Your team's default");
  await style.click();
  await page.getByRole("option", { name: "Rapid Fire" }).click();
  await onUpload.getByRole("radio", { name: "Strong" }).click();
  if (SHOTS)
    await onUpload.screenshot({
      path: `${SHOTS}/Edit Style On This Upload.png`,
      animations: "disabled",
    });
  await page.getByLabel("Choose files to upload").setInputFiles("e2e/fixtures/clip.webm");
  await expect(page.getByLabel(/^Open V\d+ clip$/)).toBeVisible({ timeout: 30_000 });

  // Run on the file, it is edited in the upload's style.
  await page.getByLabel(/^Open V\d+ clip$/).click();
  await page.getByRole("button", { name: "Run an automation" }).click();
  await page.getByRole("menuitem", { name: /Edit In A Style/ }).click();
  // What ran on the file is in its Runs tab.
  await page.getByRole("tab", { name: /^Runs/ }).click();
  const ran = page.getByRole("list", { name: "Ran on this file" });
  await ran.getByRole("link").first().click({ timeout: 30_000 });
  await expect(page.getByText("Edited in Rapid Fire, Strong.")).toBeVisible();
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/Run Edited In Style.png`, animations: "disabled" });
});

const sse = (events: object[]) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
const DESCRIBED = {
  name: "Quiet Morning",
  summary:
    "Gentle cuts that keep breaths, karaoke captions, calm graphics and a warm grade over a quiet music bed.",
  whenToUse: "Slow sit-down videos and morning routines.",
  filmed: "Sit-down",
  pace: "gentle",
  captions: "Karaoke",
  graphics: "builtin:motion_preset/calm-creator",
  grade: { warmth: 0.3 },
  sounds: "off",
  music: true,
};

test("the agent drafts an edit style from a description, approved on its page", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signUp(page, "Iris Moreau", `iris.styles.${stamp}@example.test`, "Moreau Mornings");
  const ask = "Make me a calm, warm style with karaoke captions and quiet music.";
  await page.route("**/api/agent-controller/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/agent-controller", "");
    if (path === "/stream") {
      return route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: sse([
          { type: "__thread__", threadId: "t-describe" },
          {
            type: "message_start",
            message: { id: "u-1", role: "user", content: [{ type: "text", text: ask }] },
          },
          {
            type: "message_start",
            message: {
              id: "a-1",
              role: "assistant",
              content: [
                {
                  type: "text",
                  text: "None of your edit styles is quite that, so I'll save one as a draft: gentle cuts, karaoke captions, Calm Creator graphics, a warm grade and a music bed.",
                },
              ],
            },
          },
          {
            type: "tool_approval_required",
            toolCallId: "call-draft",
            toolName: "draft_edit_style",
            category: null,
            args: {
              name: DESCRIBED.name,
              pace: "gentle",
              captions: "Karaoke",
              graphics: DESCRIBED.graphics,
              music: true,
            },
          },
        ]),
      });
    }
    if (path === "/approve") return route.fulfill({ json: { ok: true } });
    if (path === "/threads") return route.fulfill({ json: { threads: [] } });
    if (path.endsWith("/pending")) return route.fulfill({ json: { running: false, events: [] } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/effects");
  const agent = page.getByRole("complementary", { name: "Agent" });
  if (!(await agent.isVisible())) {
    await page.locator("header").getByRole("button", { name: "Open the agent" }).click();
  }
  const box = agent.getByRole("textbox").first();
  await box.fill(ask);
  await box.press("Enter");
  await expect(agent.getByText("Save this edit style as a draft?")).toBeVisible({
    timeout: 15_000,
  });
  await expect(agent.getByText("Gentle cuts that keep breaths")).toBeVisible();
  await expect(agent.getByText("Motion graphics: calm creator")).toBeVisible();
  await expect(agent.getByText("draft_edit_style")).toHaveCount(0);
  if (SHOTS) {
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/Agent Drafts An Edit Style.png` });
  }

  // Saved as the tool saves it once the person says yes.
  const session = await page.evaluate(async () => {
    const response = await fetch("/api/auth/get-session");
    return (await response.json()) as {
      user: { id: string };
      session: { activeOrganizationId: string };
    };
  });
  const saved = JSON.parse(
    execSync(
      `npx convex run style/styleLibrary:draftEditStyleAs '${JSON.stringify({
        organizationId: session.session.activeOrganizationId,
        userId: session.user.id,
        ...DESCRIBED,
      }).replaceAll("'", "'\\''")}'`,
      { encoding: "utf8" },
    ),
  ) as { id: string };

  await page.goto(`/effects/view?id=${encodeURIComponent(saved.id)}`);
  await expect(page.getByRole("heading", { level: 1, name: "Quiet Morning" })).toBeVisible();
  await expect(page.getByText(/^Edit style · .* · Waiting for approval$/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "What it does" })).toBeVisible();
  await expect(page.getByText(/Karaoke/).first()).toBeVisible();
  const bar = page.getByRole("region", { name: "Waiting for approval" });
  await expect(bar).toContainText("approve it for the team");
  if (SHOTS) {
    await page.screenshot({
      path: `${SHOTS}/Described Edit Style Waiting For Approval.png`,
      animations: "disabled",
    });
  }
  await bar.getByRole("button", { name: "Approve" }).click();
  await expect(bar).toBeHidden();

  // Approved, it is one of the team's styles to pick for an upload.
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill("http://127.0.0.1:8767");
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();
  await page.goto("/library");
  await page
    .getByRole("region", { name: "On this upload" })
    .getByRole("combobox", { name: "Edit style" })
    .click();
  await expect(page.getByRole("group", { name: "Saved by your team" })).toContainText(
    "Quiet Morning",
  );
});
