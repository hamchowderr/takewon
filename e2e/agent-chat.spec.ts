import { expect, type Page, test } from "./test";

// The agent's chat feels like any chat app: the message you send shows the moment you send
// it (the server's own copy only arrives a few seconds later), and closing the agent or
// reloading brings back the chat that was open. The agent server is stood in for here, so
// the timing is the browser's alone.

const stamp = Date.now().toString(36);
const PROMPT = "List my automations and say which are switched on.";
const REPLY = "You have no automations yet.";

const sse = (events: object[]) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");

async function standInForTheAgent(page: Page) {
  let sent = false;
  await page.route("**/api/agent-controller/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/agent-controller", "");
    if (path === "/stream") {
      // The server is slow to start the run, as the real one is before its first event.
      await new Promise((r) => setTimeout(r, 4_000));
      sent = true;
      return route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: sse([
          { type: "__thread__", threadId: "t-agent-chat" },
          {
            type: "message_start",
            message: { id: "u-1", role: "user", content: [{ type: "text", text: PROMPT }] },
          },
          {
            type: "message_start",
            message: { id: "a-1", role: "assistant", content: [{ type: "text", text: REPLY }] },
          },
        ]),
      });
    }
    if (path === "/threads") {
      const threads = sent
        ? [
            {
              id: "t-agent-chat",
              title: "List my automations",
              archived: false,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ]
        : [];
      return route.fulfill({ json: { threads } });
    }
    if (path === "/threads/t-agent-chat/messages") {
      return route.fulfill({
        json: {
          messages: [
            { id: "u-1", role: "user", parts: [{ type: "text", text: PROMPT }] },
            { id: "a-1", role: "assistant", parts: [{ type: "text", text: REPLY }] },
          ],
        },
      });
    }
    if (path === "/threads/t-agent-chat/pending") {
      return route.fulfill({ json: { running: false, events: [] } });
    }
    return route.fulfill({ json: {} });
  });
}

test("a sent message shows at once, and the chat is still there after closing the agent", async ({
  page,
}) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Tomas Reyes");
  await page.locator("#email").fill(`tomas.${stamp}@example.test`);
  await page.locator("#password").fill("agent-chat-e2e-12345");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Chat Shop");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible();

  await standInForTheAgent(page);
  await page.goto("/automations");
  const agent = page.getByRole("complementary", { name: "Agent" });
  await page.locator("header").getByRole("button", { name: "Open the agent" }).click();
  await expect(agent).toBeVisible();

  // A suggestion card sends its prompt; it shows well before the slow server answers.
  await agent.getByRole("button", { name: "What do I have?" }).click();
  await expect(agent.getByText(PROMPT)).toBeVisible({ timeout: 1_500 });
  await expect(agent.getByText("Thinking…")).toBeVisible();

  // Then the reply streams in under it, and the message is not shown twice.
  await expect(agent.getByText(REPLY)).toBeVisible({ timeout: 15_000 });
  await expect(agent.getByText(PROMPT)).toHaveCount(1);

  // Closing the agent and opening it again brings the chat back.
  await agent.getByRole("button", { name: /Close the agent/ }).click();
  await page.locator("header").getByRole("button", { name: "Open the agent" }).click();
  await expect(agent.getByText(REPLY)).toBeVisible();
  await expect(agent.getByText(PROMPT)).toHaveCount(1);

  // So does a reload, and New chat starts a fresh one.
  // (The agent stays open across a reload, as it was left.)
  await page.reload();
  await expect(agent).toBeVisible();
  await expect(agent.getByText(REPLY)).toBeVisible();
  await agent.getByRole("button", { name: "New chat" }).click();
  await expect(agent.getByText(REPLY)).toHaveCount(0);
  await expect(agent.getByRole("button", { name: "What do I have?" })).toBeVisible();
});

// dash-irr2.9: the page reloads while the agent waits on a question. The reopened chat shows
// the question again, and answering it by typing gets a reply.
const ASK = "Make chapters and a transcript for my Zoom lessons.";
const QUESTION = "Which Zoom lessons should I use?";
const ANSWER = "The ones from this week.";
const DONE = "I'll make chapters and a transcript for this week's lessons.";

async function standInForAWaitingAgent(page: Page) {
  let answered: Record<string, unknown> | null = null;
  const question = {
    type: "tool_suspended",
    toolCallId: "ask-1",
    toolName: "ask_user",
    args: { question: QUESTION },
    suspendPayload: { question: QUESTION },
  };
  const thread = {
    id: "t-waiting",
    title: "Zoom lessons",
    archived: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await page.route("**/api/agent-controller/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/agent-controller", "");
    if (path === "/stream") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      if (body.threadId === "t-waiting") {
        answered = body;
        return route.fulfill({
          status: 200,
          headers: { "content-type": "text/event-stream" },
          body: sse([
            { type: "__thread__", threadId: "t-waiting" },
            { type: "tool_end", toolCallId: "ask-1", result: { content: ANSWER } },
            {
              type: "message_start",
              message: { id: "a-2", role: "assistant", content: [{ type: "text", text: DONE }] },
            },
            { type: "agent_end", reason: "complete" },
            { type: "__done__" },
          ]),
        });
      }
      return route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: sse([
          { type: "__thread__", threadId: "t-waiting" },
          {
            type: "message_start",
            message: { id: "u-1", role: "user", content: [{ type: "text", text: ASK }] },
          },
          question,
          { type: "agent_end", reason: "suspended" },
          { type: "__done__" },
        ]),
      });
    }
    if (path === "/threads") return route.fulfill({ json: { threads: [thread] } });
    if (path === "/threads/t-waiting/messages") {
      return route.fulfill({
        json: { messages: [{ id: "u-1", role: "user", parts: [{ type: "text", text: ASK }] }] },
      });
    }
    if (path === "/threads/t-waiting/pending") {
      return route.fulfill({ json: { running: false, events: answered ? [] : [question] } });
    }
    return route.fulfill({ json: {} });
  });
  return { answered: () => answered };
}

test("a question the agent is waiting on is still there after a reload, and typing answers it", async ({
  page,
}) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Ana Duarte");
  await page.locator("#email").fill(`ana.${stamp}@example.test`);
  await page.locator("#password").fill("agent-chat-e2e-12345");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Coach Shop");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible();

  const agentServer = await standInForAWaitingAgent(page);
  await page.goto("/automations");
  const agent = page.getByRole("complementary", { name: "Agent" });
  await page.locator("header").getByRole("button", { name: "Open the agent" }).click();
  const composer = agent.getByRole("textbox").last();
  await composer.fill(ASK);
  await composer.press("Enter");
  await expect(agent.getByText(QUESTION)).toBeVisible();

  await page.reload();
  await expect(agent).toBeVisible();
  await expect(agent.getByText(ASK)).toBeVisible();
  await expect(agent.getByText(QUESTION)).toBeVisible();
  await agent.screenshot({ path: "test-results/agent-question-after-reload.png" });

  // Typing in the chat box answers the question.
  await agent.getByRole("textbox").last().fill(ANSWER);
  await agent.getByRole("textbox").last().press("Enter");
  await expect(agent.getByText(DONE)).toBeVisible();
  await expect(agent.getByText(QUESTION)).toHaveCount(0);
  expect(agentServer.answered()).toMatchObject({ text: ANSWER, threadId: "t-waiting" });
  await agent.screenshot({ path: "test-results/agent-question-answered.png" });
});

// dash-irr2.26: when the agent asks which files to use, it offers the team's own uploads as
// choices. Picking two sends both names back to the agent.
const TRY_ASK = "Try my new chapters automation on my lessons.";
const FILES_QUESTION = "Which recordings should I try it on?";
// The team's own uploads, so the question shows the files themselves.
const FILES = [{ label: "clip.webm" }, { label: "still.jpg" }];
const TRYING = "Trying it on clip.webm and still.jpg.";

async function standInForAFileQuestion(page: Page) {
  let answered: Record<string, unknown> | null = null;
  await page.route("**/api/agent-controller/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/agent-controller", "");
    if (path === "/stream") {
      return route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: sse([
          { type: "__thread__", threadId: "t-files" },
          {
            type: "message_start",
            message: { id: "u-1", role: "user", content: [{ type: "text", text: TRY_ASK }] },
          },
          {
            type: "tool_suspended",
            toolCallId: "ask-files",
            toolName: "ask_user",
            args: { question: FILES_QUESTION, options: FILES, selectionMode: "multi_select" },
            suspendPayload: {
              question: FILES_QUESTION,
              options: FILES,
              selectionMode: "multi_select",
            },
          },
          { type: "agent_end", reason: "suspended" },
          { type: "__done__" },
        ]),
      });
    }
    if (path === "/answer") {
      answered = route.request().postDataJSON() as Record<string, unknown>;
      return route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: sse([
          { type: "tool_end", toolCallId: "ask-files", result: { content: "picked" } },
          {
            type: "message_start",
            message: { id: "a-2", role: "assistant", content: [{ type: "text", text: TRYING }] },
          },
          { type: "agent_end", reason: "complete" },
          { type: "__done__" },
        ]),
      });
    }
    if (path === "/threads") return route.fulfill({ json: { threads: [] } });
    return route.fulfill({ json: {} });
  });
  return { answered: () => answered };
}

test("asked which files to use, the person picks from the team's uploads", async ({ page }) => {
  await page.goto("/sign-up");
  await page.locator("#name").fill("Ana Duarte");
  await page.locator("#email").fill(`ana.files.${stamp}@example.test`);
  await page.locator("#password").fill("agent-chat-e2e-12345");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill("Coach Shop");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible();

  // Two files in the team's storage (a stand-in toolkit signs their links).
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill("http://127.0.0.1:8767");
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();
  await page.goto("/library");
  await page
    .getByLabel("Choose files to upload")
    .setInputFiles(["e2e/fixtures/clip.webm", "e2e/fixtures/still.jpg"]);
  await expect(page.getByLabel(/^Open V\d+ clip$/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel(/^Open [A-Z]\d+ still$/)).toBeVisible({ timeout: 30_000 });

  const agentServer = await standInForAFileQuestion(page);
  await page.goto("/automations");
  const agent = page.getByRole("complementary", { name: "Agent" });
  await page.locator("header").getByRole("button", { name: "Open the agent" }).click();
  const composer = agent.getByRole("textbox").last();
  await composer.fill(TRY_ASK);
  await composer.press("Enter");
  await expect(agent.getByText(FILES_QUESTION)).toBeVisible();
  // Each choice is the file itself: the video's frame and the picture.
  await expect(agent.getByTestId("upload-frame-video")).toBeVisible();
  await expect(agent.getByTestId("upload-frame-image")).toBeVisible();
  // One place to type: the chat's own box, which says it answers the question.
  await expect(agent.getByRole("textbox")).toHaveCount(1);
  await expect(agent.getByPlaceholder("Or type your own answer…")).toBeVisible();
  // The one button shows only once something is picked.
  await expect(agent.getByRole("button", { name: /^Use / })).toHaveCount(0);

  await agent.getByRole("button", { name: "clip.webm" }).click();
  await agent.getByRole("button", { name: "still.jpg" }).click();
  // Let the video show its opening frame before the picture is taken.
  await expect
    .poll(() =>
      agent
        .getByTestId("upload-frame-video")
        .evaluate((video: HTMLVideoElement) => video.readyState),
    )
    .toBeGreaterThanOrEqual(2);
  await agent.screenshot({ path: "test-results/agent-file-choices.png" });
  await agent.getByRole("button", { name: "Use these 2 files" }).click();

  await expect(agent.getByText(TRYING)).toBeVisible();
  expect(agentServer.answered()).toMatchObject({
    answer: ["clip.webm", "still.jpg"],
    toolCallId: "ask-files",
  });
  await agent.screenshot({ path: "test-results/agent-file-choices-sent.png" });
});
