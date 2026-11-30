import { type Browser, expect, type Page, test } from "./test";

// The agent on this computer: in the desktop app the page keeps asking the agent server
// for jobs, does them with the app's own commands and answers. The app is stood in for by
// the same `__TAURI_INTERNALS__` the real one gives the page; the agent server is the real
// one, except where a job or a chat answer is handed to the page on purpose.

const stamp = Date.now().toString(36);
// SHOTS=dir saves screenshots for the pull request.
const SHOTS = process.env.SHOTS;

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  // The development badge is not part of the app.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** The desktop app, stood in for: its file picker gives nothing, its commands are logged. */
async function inTheApp(page: Page) {
  await page.addInitScript(() => {
    const calls: { command: string; args: unknown }[] = [];
    (window as unknown as { __desktopCalls: unknown[] }).__desktopCalls = calls;
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (command: string, args?: unknown) => {
        calls.push({ command, args });
        if (command === "watched_folders") return [];
        if (command === "stopped_uploads") return [];
        if (command === "choose_files") {
          // The person looks at the picker for a moment, then closes it.
          await new Promise((resolve) => setTimeout(resolve, 2_500));
          return [];
        }
        return null;
      },
    };
  });
}

async function signUp(page: Page, who = "sam") {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Sam Ortiz");
  await page.locator("#email").fill(`${who}.${stamp}@example.test`);
  await page.locator("#password").fill("computer-link-e2e-123456");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Ortiz Studio");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
}

test.describe.configure({ mode: "serial" });

/** Sam, signed in inside the desktop app for the tests that need it. */
let page: Page;

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  test.setTimeout(180_000);
  const context = await browser.newContext({ deviceScaleFactor: SHOTS ? 2 : 1 });
  page = await context.newPage();
  await inTheApp(page);
  await signUp(page);
});

test("in the desktop app, the page does the agent's job and answers the real agent server", async () => {
  // Asks get a job, open the file picker, until it is answered; later asks reach the real
  // server. (In development React starts the page's loop twice, so the first ask can be
  // dropped as the first loop stops.)
  let done = false;
  page.on("request", (request) => {
    if (request.url().includes("/api/computer-link/result")) done = true;
  });
  await page.route("**/api/computer-link/next", async (route) => {
    if (done) return route.fallback();
    return route.fulfill({
      json: { job: { id: "job-e2e-1", kind: "choose_files", args: { folder: "Interviews" } } },
    });
  });
  const answered = page.waitForResponse("**/api/computer-link/result");
  await page.goto("/");

  // The person is told the agent opened their picker.
  await expect(
    page.getByText("The agent opened your file picker.", { exact: false }),
  ).toBeVisible();
  await shot(page, "Agent Opened The File Picker");

  // The answer goes through the dashboard to the real agent server, signed as Sam: an
  // unsigned answer would be turned away there.
  const response = await answered;
  expect(JSON.parse(response.request().postData() ?? "{}")).toEqual({
    id: "job-e2e-1",
    ok: true,
    result: { sent: [], failed: [] },
  });
  expect(response.status()).toBe(200);

  const calls = await page.evaluate(
    () => (window as unknown as { __desktopCalls: { command: string }[] }).__desktopCalls,
  );
  expect(calls.map((call) => call.command)).toContain("choose_files");
});

test("in a browser, the page never asks for jobs", async ({ page: browserPage }) => {
  let asked = false;
  browserPage.on("request", (request) => {
    if (request.url().includes("/api/computer-link/")) asked = true;
  });
  await signUp(browserPage, "rae");
  await browserPage.goto("/");
  await browserPage.waitForTimeout(2_000);
  expect(asked).toBe(false);
});

const sse = (events: object[]) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
const ASK = "Open last week's clips run in Premiere.";

test("the card that asks first says what happens on the computer", async () => {
  await page.route("**/api/agent-controller/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/agent-controller", "");
    if (path === "/stream") {
      return route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: sse([
          { type: "__thread__", threadId: "t-computer" },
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
                  type: "text",
                  text: "I'll save the run's timeline, recording and clips to your computer and open it in Premiere Pro.",
                },
              ],
            },
          },
          {
            type: "tool_approval_required",
            toolCallId: "call-save",
            toolName: "computer_save_for_editor",
            category: null,
            args: { runId: "run-e2e", open: "premiere" },
          },
        ]),
      });
    }
    if (path === "/approve") return route.fulfill({ json: { ok: true } });
    if (path === "/threads") return route.fulfill({ json: { threads: [] } });
    if (path.endsWith("/pending")) return route.fulfill({ json: { running: false, events: [] } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/automations");
  const agent = page.getByRole("complementary", { name: "Agent" });
  if (!(await agent.isVisible())) {
    await page.locator("header").getByRole("button", { name: "Open the agent" }).click();
  }
  const box = agent.getByPlaceholder("Describe an automation, or a change to this one");
  await box.fill(ASK);
  await box.press("Enter");
  await expect(agent.getByText("Save this run and open it in Premiere Pro?")).toBeVisible({
    timeout: 15_000,
  });
  await expect(agent.getByText("Then the timeline opens in Premiere Pro.")).toBeVisible();
  await expect(agent.getByText("computer_save_for_editor")).toHaveCount(0);
  await shot(page, "Agent Asks Before Saving To This Computer");
});
