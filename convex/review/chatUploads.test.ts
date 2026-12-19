import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { uploadPageUrl } from "./chatUploads";
import { placeOf, teamsDialogLink } from "../lib/chatUploadPlaces";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit, fakeToolkitStorage } from "../test.toolkit";

// Files from the chat apps (chatUploads.ts): the agent asks for an upload page in the chat
// it is asked in, the button for it is posted there in the app's own way, files sent from
// the page go straight to the team's bucket as that person's uploads, and the chat hears
// they arrived. The chat apps are stand-ins here.

const TOKEN = "xoxb-1111-2222-good";
const SIGNING = "0123456789abcdef0123456789abcdef";

type Call = { app: string; method: string; body: Record<string, unknown> };
let calls: Call[] = [];
let toolkit: ReturnType<typeof fakeToolkitStorage> | null = null;
let current: ReturnType<typeof backend> | null = null;

beforeEach(() => {
  process.env.CONNECTIONS_SECRET = "a-connections-secret-of-at-least-32-chars";
  process.env.SITE_URL = "https://dash.test";
  process.env.SLACK_API_URL = "https://slack.test/api/";
  process.env.TELEGRAM_API_URL = "https://telegram.test";
  process.env.TELEGRAM_BOT_TOKEN = "tg-token";
  process.env.DISCORD_API_URL = "https://discord.test/api";
  process.env.DISCORD_BOT_TOKEN = "discord-bot";
  calls = [];
  // The chat apps; the toolkit stand-in below answers its own address and passes the rest here.
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const json = () => {
      try {
        return JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      } catch {
        return Object.fromEntries(new URLSearchParams(String(init?.body ?? "")));
      }
    };
    if (url.startsWith("https://slack.test/api/")) {
      const method = url.replace("https://slack.test/api/", "");
      const body = json();
      calls.push({ app: "slack", method, body });
      if (method === "auth.test") {
        return Response.json({ ok: true, team_id: "T0SALT", team: "Salt House", user_id: "U0BOT" });
      }
      if (method === "chat.postMessage") {
        return Response.json({ ok: true, channel: body.channel, ts: "1700000000.0001" });
      }
      return Response.json({ ok: true });
    }
    if (url.startsWith("https://telegram.test/")) {
      calls.push({ app: "telegram", method: url.split("/").at(-1)!, body: json() });
      return Response.json({ ok: true, result: { message_id: 7 } });
    }
    if (url.startsWith("https://discord.test/api")) {
      calls.push({ app: "discord", method: `${init?.method} ${url}`, body: json() });
      return Response.json({ id: "msg-1" });
    }
    return new Response("unknown", { status: 404 });
  });
});

afterEach(async () => {
  vi.useRealTimers();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await current?.finishInProgressScheduledFunctions();
  current = null;
  toolkit?.restore();
  toolkit = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.DISCORD_BOT_TOKEN;
});

async function studio() {
  toolkit = fakeToolkitStorage();
  const t = backend();
  current = t;
  process.env.SITE_URL = "https://dash.test";
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team], "owner");
  const other = await addTeam(t, "Other Team");
  const sam = await addPerson(t, "Sam Stone", [other], "owner");
  await connectToolkit(t, team, maya.id);
  return { t, team, maya, other, sam };
}

/** The token in a page address the agent was given. */
const tokenOf = (url: string) => url.split("/upload/")[1]!;

async function settle(t: ReturnType<typeof backend>) {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await t.finishAllScheduledFunctions(() => {});
}

describe("an upload page asked for in a chat app", () => {
  test("in a private Telegram chat, the button opens the page as a Mini App", async () => {
    const { t, team, maya } = await studio();
    const made = await maya.as.mutation(api.review.chatUploads.makeLink, {
      organizationId: team,
      chatRef: "telegram:123456",
    });
    expect(made.app).toBe("telegram");
    expect(made.url).toMatch(/^https:\/\/dash\.test\/upload\/[a-f0-9]{48}$/);
    expect(made.expiresAt - Date.now()).toBeGreaterThan(59 * 60_000);
    await settle(t);
    const sent = calls.find((call) => call.app === "telegram" && call.method === "sendMessage")!;
    expect(sent.body).toMatchObject({
      chat_id: "123456",
      reply_markup: { inline_keyboard: [[{ text: "Choose files", web_app: { url: made.url } }]] },
    });
    expect(String(sent.body.text)).toContain("any size");
  });

  test("in a Telegram group the button is a plain link, in the same topic", async () => {
    const { t, team, maya } = await studio();
    const made = await maya.as.mutation(api.review.chatUploads.makeLink, {
      organizationId: team,
      chatRef: "telegram:-100200:42",
    });
    await settle(t);
    const sent = calls.find((call) => call.method === "sendMessage")!;
    expect(sent.body).toMatchObject({
      chat_id: "-100200",
      message_thread_id: 42,
      reply_markup: { inline_keyboard: [[{ text: "Choose files", url: made.url }]] },
    });
  });

  test("in Discord, a link button in the same channel", async () => {
    const { t, team, maya } = await studio();
    const made = await maya.as.mutation(api.review.chatUploads.makeLink, {
      organizationId: team,
      chatRef: "discord:@me:dm-channel",
    });
    await settle(t);
    const sent = calls.find((call) => call.app === "discord")!;
    expect(sent.method).toBe("POST https://discord.test/api/channels/dm-channel/messages");
    expect(sent.body.components).toEqual([
      { type: 1, components: [{ type: 2, style: 5, label: "Choose files", url: made.url }] },
    ]);
  });

  test("only in a chat app, only for someone on the team, and only with storage to send to", async () => {
    const { t, team, maya, sam } = await studio();
    await expect(
      maya.as.mutation(api.review.chatUploads.makeLink, {
        organizationId: team,
        chatRef: "web:abc",
      }),
    ).rejects.toThrow(/Slack, Discord, Telegram and Teams/);
    await expect(
      sam.as.mutation(api.review.chatUploads.makeLink, {
        organizationId: team,
        chatRef: "telegram:1",
      }),
    ).rejects.toThrow(/not on this team/);
    const bare = await addTeam(t, "No Toolkit");
    const ines = await addPerson(t, "Ines Duarte", [bare], "owner");
    await expect(
      ines.as.mutation(api.review.chatUploads.makeLink, {
        organizationId: bare,
        chatRef: "telegram:1",
      }),
    ).rejects.toThrow(/nowhere for files to go/);
  });
});

describe("sending files from the page", () => {
  test("a file goes to the bucket as the person's upload, joins the Library, and the chat hears it", async () => {
    const { t, team, maya } = await studio();
    const made = await maya.as.mutation(api.review.chatUploads.makeLink, {
      organizationId: team,
      chatRef: "telegram:123456",
    });
    const token = tokenOf(made.url);
    // Nobody signs in on the page: the link is the key.
    const about = await t.query(api.review.chatUploads.about, { token });
    expect(about).toMatchObject({
      state: "open",
      teamName: "Salt House",
      personName: "Maya Ortiz",
    });

    const started = await t.action(api.review.chatUploads.start, {
      token,
      fileName: "Interview.mp4",
      contentType: "video/mp4",
      size: 5000,
    });
    expect(started.uploadUrl).toMatch(/method=PUT/);
    await t.mutation(api.review.chatUploads.finish, { token, uploadId: started.uploadId });
    await settle(t);

    const upload = await t.run((ctx) => ctx.db.get(started.uploadId));
    expect(upload).toMatchObject({ status: "ready", source: "telegram", createdBy: maya.id });
    const item = await t.run((ctx) =>
      ctx.db
        .query("libraryItems")
        .withIndex("by_upload", (q) => q.eq("uploadId", started.uploadId))
        .first(),
    );
    expect(item?.importedFrom).toBe("telegram");
    const page = await t.query(api.review.chatUploads.about, { token });
    expect(page.state === "open" && page.files).toEqual([
      expect.objectContaining({ fileName: "Interview.mp4", ready: true, shortId: item?.shortId }),
    ]);
    const said = calls.filter((call) => call.method === "sendMessage").at(-1)!;
    expect(String(said.body.text)).toBe(
      `Got Interview.mp4. It is in the Library as ${item?.shortId} (https://dash.test/library/${item?._id}). Tell me what to do with it.`,
    );
  });

  test("a big file goes in parts through the page too", async () => {
    const { t, team, maya } = await studio();
    const { url } = await maya.as.mutation(api.review.chatUploads.makeLink, {
      organizationId: team,
      chatRef: "telegram:123456",
    });
    const token = tokenOf(url);
    const started = await t.action(api.review.chatUploads.start, {
      token,
      fileName: "Full Shoot.mov",
      contentType: "video/quicktime",
      size: 150 * 1024 * 1024,
    });
    expect(started.parts?.partCount).toBe(3);
    const links = await t.action(api.review.chatUploads.signParts, {
      token,
      uploadId: started.uploadId,
      partNumbers: [1, 2, 3],
    });
    expect(links).toHaveLength(3);
    await t.action(api.review.chatUploads.completeParts, {
      token,
      uploadId: started.uploadId,
      parts: [1, 2, 3].map((partNumber) => ({ partNumber, etag: `e${partNumber}` })),
    });
    await t.mutation(api.review.chatUploads.finish, { token, uploadId: started.uploadId });
    expect((await t.run((ctx) => ctx.db.get(started.uploadId)))?.status).toBe("ready");
  });

  test("a page can't touch a file it did not send, and stops working after an hour", async () => {
    vi.useFakeTimers();
    const { t, team, maya } = await studio();
    const first = tokenOf(
      (
        await maya.as.mutation(api.review.chatUploads.makeLink, {
          organizationId: team,
          chatRef: "telegram:1",
        })
      ).url,
    );
    const second = tokenOf(
      (
        await maya.as.mutation(api.review.chatUploads.makeLink, {
          organizationId: team,
          chatRef: "telegram:2",
        })
      ).url,
    );
    const started = await t.action(api.review.chatUploads.start, {
      token: first,
      fileName: "a.mp4",
      contentType: "video/mp4",
      size: 10,
    });
    await expect(
      t.mutation(api.review.chatUploads.finish, { token: second, uploadId: started.uploadId }),
    ).rejects.toThrow(/not sent from here/);
    await expect(
      t.action(api.review.chatUploads.cancel, { token: second, uploadId: started.uploadId }),
    ).rejects.toThrow(/not sent from here/);

    expect(await t.query(api.review.chatUploads.about, { token: "f".repeat(48) })).toEqual({
      state: "missing",
    });
    vi.advanceTimersByTime(61 * 60_000);
    expect(await t.query(api.review.chatUploads.about, { token: first })).toEqual({
      state: "expired",
    });
    await expect(
      t.action(api.review.chatUploads.start, {
        token: first,
        fileName: "b.mp4",
        contentType: "video/mp4",
        size: 10,
      }),
    ).rejects.toThrow(/run out/);
  });
});

describe("in Slack", () => {
  async function withSlack() {
    const found = await studio();
    await found.maya.as.action(api.integrations.slack.connect, {
      organizationId: found.team,
      botToken: TOKEN,
      signingSecret: SIGNING,
    });
    calls = [];
    return found;
  }

  function opened(t: ReturnType<typeof backend>, url: string) {
    const body = JSON.stringify({
      type: "event_callback",
      team_id: "T0SALT",
      event: {
        type: "entity_details_requested",
        user: "U0MAYA",
        trigger_id: "123.456.abc",
        entity_url: url,
      },
    });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = `v0=${createHmac("sha256", SIGNING).update(`v0:${timestamp}:${body}`).digest("hex")}`;
    return t.fetch("/slack/entity-details", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-slack-request-timestamp": timestamp,
        "x-slack-signature": signature,
      },
      body,
    });
  }

  test("the page is a card that opens in Slack's side panel, in the thread it was asked in", async () => {
    const { t, team, maya } = await withSlack();
    const { url } = await maya.as.mutation(api.review.chatUploads.makeLink, {
      organizationId: team,
      chatRef: "slack:C0VIDEO:1700000000.0100",
    });
    await settle(t);
    const posted = calls.find((call) => call.method === "chat.postMessage")!;
    expect(posted.body).toMatchObject({ channel: "C0VIDEO", thread_ts: "1700000000.0100" });
    expect(posted.body.metadata).toEqual({
      entities: [
        expect.objectContaining({
          url,
          entity_type: "slack#/entities/file",
          entity_payload: expect.objectContaining({
            attributes: expect.objectContaining({
              full_size_preview: { is_supported: true, mime_type: "application/vnd.slack-embed" },
            }),
          }),
        }),
      ],
    });
    // Its button opens the page in the browser, for apps made before the card was possible.
    expect(JSON.stringify(posted.body.blocks)).toContain(url);

    // Opening the card: Slack asks what the panel shows, and gets the page.
    const answer = await opened(t, url);
    expect(answer.status).toBe(200);
    const shown = calls.find((call) => call.method === "entity.presentDetails")!;
    expect(shown.body).toMatchObject({
      trigger_id: "123.456.abc",
      metadata: {
        url,
        entity_payload: {
          attributes: {
            full_size_preview: {
              is_supported: true,
              mime_type: "application/vnd.slack-embed",
              preview_url: url,
            },
          },
        },
      },
    });
  });

  test("a run-out page, or a forged ask, shows nothing", async () => {
    vi.useFakeTimers();
    const { t, team, maya } = await withSlack();
    const { url } = await maya.as.mutation(api.review.chatUploads.makeLink, {
      organizationId: team,
      chatRef: "slack:C0VIDEO",
    });
    const forged = await t.fetch("/slack/entity-details", {
      method: "POST",
      headers: { "x-slack-request-timestamp": "1", "x-slack-signature": "v0=nope" },
      body: JSON.stringify({
        type: "event_callback",
        team_id: "T0SALT",
        event: { type: "entity_details_requested", trigger_id: "1", entity_url: url },
      }),
    });
    expect(forged.status).toBe(401);
    vi.advanceTimersByTime(61 * 60_000);
    await opened(t, url);
    const shown = calls.find((call) => call.method === "entity.presentDetails")!;
    expect(shown.body).toMatchObject({ error: { status: "custom" } });
    expect(shown.body.metadata).toBeUndefined();
  });

  test("an app made before Work Objects still gets the button", async () => {
    const { t, team, maya } = await withSlack();
    vi.stubGlobal(
      "fetch",
      ((real) => async (input: string | URL, init?: RequestInit) => {
        const body = String(init?.body ?? "");
        if (String(input).endsWith("chat.postMessage") && body.includes('"metadata"')) {
          calls.push({ app: "slack", method: "refused", body: {} });
          return Response.json({ ok: false, error: "invalid_metadata" });
        }
        return real(input, init);
      })(globalThis.fetch),
    );
    const { url } = await maya.as.mutation(api.review.chatUploads.makeLink, {
      organizationId: team,
      chatRef: "slack:C0VIDEO",
    });
    await settle(t);
    expect(calls.some((call) => call.method === "refused")).toBe(true);
    const posted = calls.filter((call) => call.method === "chat.postMessage").at(-1)!;
    expect(posted.body.metadata).toBeUndefined();
    expect(JSON.stringify(posted.body.blocks)).toContain(url);
  });
});

describe("where a chat is", () => {
  test("reads each app's thread id", () => {
    expect(placeOf("slack:C1:1700.1")).toEqual({ app: "slack", channel: "C1", threadTs: "1700.1" });
    expect(placeOf("slack:D1")).toEqual({ app: "slack", channel: "D1", threadTs: null });
    expect(placeOf("discord:g1:c1:t1")).toEqual({
      app: "discord",
      channelId: "t1",
      inThread: true,
    });
    expect(placeOf("discord:@me:c1")).toEqual({
      app: "discord",
      channelId: "c1",
      inThread: false,
    });
    const b64 = (text: string) => Buffer.from(text).toString("base64url");
    expect(
      placeOf(`teams:${b64("a:1@thread.tacv2")}:${b64("https://smba.example/teams/")}:channel`),
    ).toEqual({
      app: "teams_chat",
      conversationId: "a:1@thread.tacv2",
      serviceUrl: "https://smba.example/teams/",
    });
    expect(placeOf("telegram:biz:x:1")).toBeNull();
    expect(placeOf("web:1")).toBeNull();
  });

  test("Teams opens the page in a dialog inside Teams", () => {
    const link = new URL(teamsDialogLink("app-1", "https://dash.test/upload/abc", "Send files"));
    expect(link.origin + link.pathname).toBe("https://teams.microsoft.com/l/task/app-1");
    expect(link.searchParams.get("url")).toBe("https://dash.test/upload/abc");
    expect(link.searchParams.get("fallbackUrl")).toBe("https://dash.test/upload/abc");
  });

  test("a preview behind Vercel's sign-in lets the page open inside the chat app", () => {
    process.env.SITE_URL = "https://preview.example";
    expect(uploadPageUrl("abc")).toBe("https://preview.example/upload/abc");
    process.env.VERCEL_PREVIEW_BYPASS_SECRET = "pass";
    const link = new URL(uploadPageUrl("abc"));
    expect(link.pathname).toBe("/upload/abc");
    expect(link.searchParams.get("x-vercel-protection-bypass")).toBe("pass");
    expect(link.searchParams.get("x-vercel-set-bypass-cookie")).toBe("samesitenone");
    delete process.env.VERCEL_PREVIEW_BYPASS_SECRET;
  });
});
