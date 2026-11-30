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

  await expect(agent.getByText('Looking for "lower third" in your Style Library')).toBeVisible({
    timeout: 15_000,
  });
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
