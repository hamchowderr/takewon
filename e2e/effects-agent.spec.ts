import { execSync } from "node:child_process";

import { expect, test } from "./test";

// The agent and the Style Library in a real browser: what it found shows in plain words,
// and drawing a preview asks first. The agent's answer is handed to the page, so the
// chat is shown as it is drawn, without a model.

const stamp = Date.now().toString(36);
// SHOTS=dir saves screenshots for the pull request.
const SHOTS = process.env.SHOTS;

const sse = (events: object[]) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
const ASK = "Which lower thirds would suit my podcast? Show me one on my video.";

test("the agent finds effects for a video and asks before previewing one", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/sign-up");
  await page.locator("#name").fill("Ana Silva");
  await page.locator("#email").fill(`effects-agent.${stamp}@example.test`);
  await page.locator("#password").fill("effects-agent-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Silva Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });

  await page.route("**/api/agent-controller/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/agent-controller", "");
    if (path === "/stream") {
      return route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: sse([
          { type: "__thread__", threadId: "t-effects" },
          {
            type: "message_start",
            message: { id: "u-1", role: "user", content: [{ type: "text", text: ASK }] },
          },
          {
            type: "message_start",
            message: {
              id: "a-1",
              role: "assistant",
              content: [
                {
                  type: "tool_call",
                  id: "call-search",
                  name: "search_styles",
                  args: { query: "lower third" },
                },
                {
                  type: "tool_result",
                  id: "call-search",
                  name: "search_styles",
                  result: {
                    total: 1,
                    entries: [{ id: "builtin:piece/lower_third", name: "Name Lower Third" }],
                  },
                },
                {
                  type: "text",
                  text: "Name Lower Third suits a podcast: it names each guest when they first speak. I'll draw it on 6 seconds of your newest video so you can see it.",
                },
              ],
            },
          },
          {
            type: "tool_approval_required",
            toolCallId: "call-preview",
            toolName: "preview_style",
            category: null,
            args: { id: "builtin:piece/lower_third" },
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
  await box.fill(ASK);
  await box.press("Enter");

  // The agent's steps sit folded under one line; open it to read them.
  const steps = agent.getByRole("button", { name: "Worked through 1 step" });
  await expect(steps).toBeVisible({ timeout: 15_000 });
  await steps.click();
  await expect(agent.getByText('Looking for "lower third" in your Style Library')).toBeVisible();
  await expect(agent.getByText("Draw this effect on your newest video?")).toBeVisible();
  // Tool ids never show in the chat.
  await expect(agent.getByText("preview_style")).toHaveCount(0);
  await expect(agent.getByText("search_styles")).toHaveCount(0);
  if (SHOTS) {
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/Agent Finds Effects And Asks Before Previewing.png` });
  }
});

const PRICE_TAG = {
  kind: "piece",
  name: "Price Tag",
  summary: "A price on a small tag that rises in at the bottom.",
  whenToUse: "When a price is said.",
  tags: ["price", "tag"],
  place: "bottom",
  seconds: 3,
  block: {
    html: "<style>.tag{position:absolute;left:var(--side);bottom:var(--lt-bottom);background:var(--accent);color:var(--ink);font:800 calc(var(--u)*7) var(--font);padding:calc(var(--u)*1.2) calc(var(--u)*3);border-radius:calc(var(--u)*2);box-shadow:0 calc(var(--u)*1) calc(var(--u)*3) rgba(0,0,0,.35);animation:rise .45s cubic-bezier(.2,.9,.3,1.2) var(--t0) both}@keyframes rise{from{transform:translateY(60%) scale(.9);opacity:0}}</style><div class='tag'>{{price}}</div>",
    fields: [{ name: "price", kind: "text", default: "$49" }],
  },
};

test("a draft the agent wrote is previewed and approved on its page", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/sign-up");
  await page.locator("#name").fill("Rui Costa");
  await page.locator("#email").fill(`effects-draft.${stamp}@example.test`);
  await page.locator("#password").fill("effects-agent-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Costa Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill("http://127.0.0.1:8767");
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  await page.goto("/library");
  await page.getByLabel("Choose files to upload").setInputFiles("e2e/fixtures/clip.webm");
  await page
    .getByLabel(/^Open V\d+ clip$/)
    .first()
    .click({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/library\/[a-z0-9]+$/);
  const itemId = new URL(page.url()).pathname.split("/").pop()!;
  const upload = execSync("npx convex data libraryItems --limit 50 --order desc --format jsonl", {
    encoding: "utf8",
  })
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { _id: string; organizationId: string; createdBy: string })
    .find((item) => item._id === itemId)!;

  // The agent drafts the effect, as draft_style does.
  const saved = JSON.parse(
    execSync(
      `npx convex run style/styleLibrary:draftAs '${JSON.stringify({
        organizationId: upload.organizationId,
        userId: upload.createdBy,
        ...PRICE_TAG,
      }).replaceAll("'", "'\\''")}'`,
      { encoding: "utf8" },
    ),
  ) as { id: string };

  await page.goto(`/effects/view?id=${encodeURIComponent(saved.id)}`);
  await expect(page.getByRole("heading", { level: 1, name: "Price Tag" })).toBeVisible();
  const bar = page.getByRole("region", { name: "Waiting for approval" });
  await expect(bar).toContainText("approve it for the team");
  await expect(async () => {
    await page.getByRole("button", { name: "Preview it on your video" }).click();
    await expect(page.getByText("Drawing it on your video")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  await expect(page.getByLabel(/^Price Tag on /)).toBeVisible({ timeout: 90_000 });
  if (SHOTS) {
    await page.screenshot({
      path: `${SHOTS}/Draft Effect Waiting For Approval.png`,
      animations: "disabled",
    });
  }

  await bar.getByRole("button", { name: "Approve" }).click();
  await expect(bar).toBeHidden();
  await expect(page.getByText("Waiting for approval")).toHaveCount(0);
  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/Draft Effect Approved.png`, animations: "disabled" });
  }
});
