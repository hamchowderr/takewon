import { createHmac } from "node:crypto";

import { AGENT_SECRET } from "../playwright.config";
import { expect, type Page, test } from "./test";

// The agent and alerts in Telegram, in a real browser against a real backend: an owner
// opens the dashboard's bot from Settings with a one-time code, the bot (played here by
// asking the dashboard the way the agent server does) links them when they press Start,
// the agent then knows who wrote, Notifications gets a Telegram column, and the owner
// adds the bot to a group, is told tagging it there needs privacy mode off, and picks the
// group for review activity.

const CONVEX = "http://127.0.0.1:3210";
// The Telegram stand-in (e2e/telegram-stand-in.mjs), which keeps what the bot sent.
const TELEGRAM_API = "http://127.0.0.1:8774";
const CONVEX_SITE = "http://127.0.0.1:3211";
const stamp = Date.now().toString(36);
const telegramUser = String(5_000_000 + Math.floor(Math.random() * 1_000_000));
const groupChat = `-100${Date.now()}`;

/** A short-lived token the agent server signs its questions to the dashboard with. */
function agentToken() {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const iat = Math.floor(Date.now() / 1000);
  const body = `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: "agent-server", aud: "takewon-dashboard", iat, exp: iat + 300 })}`;
  return `${body}.${createHmac("sha256", AGENT_SECRET).update(body).digest("base64url")}`;
}

/** What the agent server asks the dashboard, signed as it signs them. */
async function asAgent<T>(path: string, body: Record<string, string>): Promise<T> {
  const response = await fetch(`${CONVEX_SITE}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${agentToken()}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as T;
}

/** Presses a button that opens Telegram and returns the one-time code in its address. */
async function codeFrom(page: Page, button: string, param: "start" | "startgroup") {
  const [tab] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("button", { name: button }).click(),
  ]);
  await tab.waitForURL(/^https:\/\/t\.me\//);
  const url = new URL(tab.url());
  expect(url.pathname).toBe("/TakewonStandInBot");
  const code = url.searchParams.get(param);
  expect(code).toMatch(/^[0-9a-f]{32}$/);
  await tab.close();
  return code!;
}

test("links a Telegram from Settings, then a group for review activity", async ({ page }) => {
  // Telegram itself is not reached: the tab it opens gets a blank page.
  await page
    .context()
    .route("https://t.me/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<p>Telegram</p>" }),
    );
  await page.goto("/sign-up");
  await page.locator("#name").fill("Harbour Owner");
  await page.locator("#email").fill(`owner.telegram.${stamp}@example.test`);
  await page.locator("#password").fill("telegram-e2e-password-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });
  await page.getByPlaceholder("Your company or channel").fill(`Harbour Films ${stamp}`);
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Add your brand" })).toBeVisible({
    timeout: 30_000,
  });
  await page.goto("/settings/toolkit");
  await page.locator("#baseUrl").fill("http://127.0.0.1:8767");
  await page.locator("#apiKey").fill("stand-in-key-1234");
  await page.getByRole("button", { name: "Test and connect" }).click();
  await expect(page.getByText("Your Own Toolkit", { exact: true })).toBeVisible();

  await page.goto("/settings/integrations/telegram");
  await expect(page.getByRole("heading", { level: 1, name: "Telegram" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Telegram logo" })).toBeVisible();
  await expect(page.getByText(/@TakewonStandInBot/)).toBeVisible();

  // Before linking, the agent does not know this Telegram account.
  expect(
    await asAgent("/telegram/person", {
      chatId: telegramUser,
      telegramUserId: telegramUser,
      isGroup: "false",
    }),
  ).toEqual({
    ok: false,
    reason: "not_linked",
    connectUrl: "http://localhost:3000/link/telegram",
  });

  const code = await codeFrom(page, "Link My Telegram", "start");
  await expect(page.getByRole("status")).toHaveText(/press Start in Telegram/);
  // They press Start: the bot sends the code to the dashboard.
  const linked = await asAgent<{ result: string; teamName: string }>("/telegram/link", {
    code,
    telegramUserId: telegramUser,
    chatId: telegramUser,
    isGroup: "false",
    telegramName: "Harbour O",
    username: `harbour${stamp}`,
  });
  expect(linked).toEqual({ result: "linked", teamName: `Harbour Films ${stamp}` });
  await expect(page.getByText("Linked as")).toBeVisible();
  await expect(page.getByText("Harbour O", { exact: true })).toBeVisible();
  // The same code never works twice.
  expect(
    (
      await asAgent<{ result: string }>("/telegram/link", {
        code,
        telegramUserId: "1",
        chatId: "1",
        isGroup: "false",
        telegramName: "Someone else",
      })
    ).result,
  ).toBe("expired");

  // Now the agent works for them when they write to the bot.
  const person = await asAgent<{
    ok: boolean;
    name: string;
    organizationId: string;
    convexToken: string;
  }>("/telegram/person", {
    chatId: telegramUser,
    telegramUserId: telegramUser,
    isGroup: "false",
  });
  expect(person).toMatchObject({ ok: true, name: "Harbour Owner" });

  // They want to send the agent a video: it asks for an upload page in their chat, as
  // them, and Telegram gets a button that opens it as a Mini App.
  const made = await fetch(`${CONVEX}/api/mutation`, {
    method: "POST",
    headers: { authorization: `Bearer ${person.convexToken}`, "content-type": "application/json" },
    body: JSON.stringify({
      path: "review/chatUploads:makeLink",
      args: { organizationId: person.organizationId, chatRef: `telegram:${telegramUser}` },
      format: "json",
    }),
  });
  const link = (await made.json()) as { status: string; value: { url: string } };
  expect(link.status).toBe("success");
  await expect
    .poll(async () => {
      const sent = (await (await fetch(`${TELEGRAM_API}/stand-in/sent`)).json()) as {
        method: string;
        body: { chat_id?: string; reply_markup?: unknown };
      }[];
      return sent.find(
        (call) => call.method === "sendMessage" && call.body.chat_id === telegramUser,
      )?.body.reply_markup;
    })
    .toEqual({ inline_keyboard: [[{ text: "Choose files", web_app: { url: link.value.url } }]] });

  // The page needs no sign-in: a new browser opens it and sends a file to the team.
  const phone = await page.context().browser()!.newPage();
  await phone.goto(link.value.url);
  await expect(
    phone.getByRole("heading", { name: `Send files to Harbour Films ${stamp}` }),
  ).toBeVisible();
  await phone.screenshot({ path: "test-results/chat-upload-page.png" });
  await phone.getByLabel("Files to send").setInputFiles({
    name: "Harbour teaser.mp4",
    mimeType: "video/mp4",
    buffer: Buffer.alloc(64 * 1024),
  });
  const sentFile = phone.getByRole("list", { name: "Files sent" });
  await expect(sentFile.getByText(/In the Library as /)).toBeVisible({ timeout: 30_000 });
  await phone.screenshot({ path: "test-results/chat-upload-sent.png" });
  await phone.close();
  // The chat hears it arrived, and it is in the team's Library.
  await expect
    .poll(async () => {
      const sent = (await (await fetch(`${TELEGRAM_API}/stand-in/sent`)).json()) as {
        method: string;
        body: { chat_id?: string; text?: string };
      }[];
      return sent.some(
        (call) =>
          call.body.chat_id === telegramUser &&
          /^Got Harbour teaser\.mp4/.test(call.body.text ?? ""),
      );
    })
    .toBe(true);
  await page.goto("/library");
  await expect(page.getByRole("link", { name: "Open V1 Harbour teaser" })).toBeVisible();
  await expect(page.getByText("From Telegram").first()).toBeVisible();

  // Notifications now offers Telegram for each kind of news.
  await page.goto("/settings/notifications");
  const telegramColumn = page.getByRole("columnheader", { name: "Telegram" });
  await expect(telegramColumn).toBeVisible();
  await expect(telegramColumn.locator("svg")).toBeVisible();
  await expect(
    page.getByRole("switch", { name: /An approval is waiting.*: in Telegram/ }),
  ).toBeChecked();

  // The owner adds the bot to the team's group; Telegram asks which, and the bot is in.
  await page.goto("/settings/integrations/telegram");
  const groupCode = await codeFrom(page, "Add to a Group", "startgroup");
  const added = await asAgent<{ result: string }>("/telegram/link", {
    code: groupCode,
    telegramUserId: telegramUser,
    chatId: groupChat,
    isGroup: "true",
    chatTitle: "Harbour edit team",
    telegramName: "Harbour O",
  });
  expect(added.result).toBe("added");
  const groups = page.getByRole("region", { name: "Your Telegram Groups" });
  await expect(groups.getByText("Harbour edit team")).toBeVisible();
  // The bot joined in privacy mode, so tagging it there can't reach it: Settings says so.
  await expect(groups.getByRole("note")).toContainText("send /setprivacy to @BotFather");

  await groups.getByRole("button", { name: "Post Reviews Here" }).click();
  await expect(groups.getByText(/review activity posts here/)).toBeVisible();
  await expect(groups.getByRole("button", { name: "Stop Review Posts" })).toBeVisible();

  // Unlinking stops the agent working for them.
  await page.getByRole("button", { name: "Unlink" }).click();
  await expect(page.getByRole("button", { name: "Link My Telegram" })).toBeVisible();
});
