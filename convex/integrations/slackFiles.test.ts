import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { sharedFiles } from "./slackFiles";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit, fakeToolkitStorage } from "../test.toolkit";

// Videos sent to the team's Slack app (slackFiles.ts) are copied from Slack into the
// team's bucket a part at a time, as the sender's upload, and the thread hears they are in
// the Library. Slack and the bucket are stand-ins here.

const TOKEN = "xoxb-1111-2222-good";
const SIGNING = "0123456789abcdef0123456789abcdef";
const MIB = 1024 * 1024;

type Call = { method: string; body: Record<string, unknown> };
let calls: Call[] = [];
let parts: { partNumber: number; bytes: number }[] = [];
let downloads: { url: string; auth: string | null }[] = [];
// The files Slack has, by id: their size, and whether Slack hands them over.
let slackFiles: Record<string, { name: string; mimetype: string; size: number; refuse?: boolean }> =
  {};
let toolkit: ReturnType<typeof fakeToolkitStorage> | null = null;
let current: ReturnType<typeof backend> | null = null;

beforeEach(() => {
  process.env.CONNECTIONS_SECRET = "a-connections-secret-of-at-least-32-chars";
  process.env.SLACK_API_URL = "https://slack.test/api/";
  calls = [];
  parts = [];
  downloads = [];
  slackFiles = {};
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://slack.test/api/")) {
      const method = url.replace("https://slack.test/api/", "");
      const raw = String(init?.body ?? "");
      const body = raw.startsWith("{")
        ? (JSON.parse(raw) as Record<string, unknown>)
        : Object.fromEntries(new URLSearchParams(raw));
      calls.push({ method, body });
      if (method === "auth.test") {
        return Response.json({ ok: true, team_id: "T0SALT", team: "Salt House", user_id: "U0BOT" });
      }
      if (method === "users.info") {
        const email = body.user === "U0MAYA" ? "maya.ortiz@example.test" : "stranger@else.test";
        return Response.json({ ok: true, user: { id: body.user, profile: { email } } });
      }
      if (method === "files.info") {
        const file = slackFiles[String(body.file)];
        if (!file) return Response.json({ ok: false, error: "file_not_found" });
        return Response.json({
          ok: true,
          file: {
            id: body.file,
            ...file,
            url_private_download: `https://files.slack.test/${String(body.file)}/download`,
          },
        });
      }
      return Response.json({ ok: true, ts: "1700000000.0002" });
    }
    if (url.startsWith("https://files.slack.test/")) {
      const auth = new Headers(init?.headers).get("authorization");
      downloads.push({ url, auth });
      const file = slackFiles[url.split("/")[3]!];
      if (!file || file.refuse || auth !== `Bearer ${TOKEN}`) {
        return new Response("no", { status: 403 });
      }
      // Sent the way a network does: in small pieces, not all at once.
      let left = file.size;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (left <= 0) return controller.close();
          const piece = Math.min(left, 3 * MIB);
          left -= piece;
          controller.enqueue(new Uint8Array(piece));
        },
      });
      return new Response(stream, { status: 200 });
    }
    // One part of a file, sent to the bucket.
    if (url.startsWith("https://r2.example/") && init?.method === "PUT") {
      const partNumber = Number(new URL(url).searchParams.get("partNumber"));
      parts.push({ partNumber, bytes: (init.body as Uint8Array).byteLength });
      return new Response(null, { status: 200, headers: { etag: `"e${partNumber}"` } });
    }
    return new Response("unknown", { status: 404 });
  });
});

afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await current?.finishInProgressScheduledFunctions();
  current = null;
  toolkit?.restore();
  toolkit = null;
  vi.unstubAllGlobals();
});

async function studio() {
  toolkit = fakeToolkitStorage();
  const t = backend();
  current = t;
  process.env.SITE_URL = "https://dash.test";
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team], "owner");
  await connectToolkit(t, team, maya.id);
  await maya.as.action(api.integrations.slack.connect, {
    organizationId: team,
    botToken: TOKEN,
    signingSecret: SIGNING,
  });
  calls = [];
  return { t, team, maya };
}

async function settle(t: ReturnType<typeof backend>) {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await t.finishAllScheduledFunctions(() => {});
}

function dm(files: { id: string }[], user = "U0MAYA") {
  return {
    type: "event_callback",
    team_id: "T0SALT",
    event: {
      type: "message",
      subtype: "file_share",
      channel_type: "im",
      user,
      channel: "D0MAYA",
      ts: "1700000000.0100",
      files: files.map((file) => ({ ...file, file_access: "check_file_info" })),
    },
  };
}

function sent(t: ReturnType<typeof backend>, event: unknown, signing = SIGNING) {
  const body = JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = `v0=${createHmac("sha256", signing).update(`v0:${timestamp}:${body}`).digest("hex")}`;
  return t.fetch("/slack/files", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-slack-request-timestamp": timestamp,
      "x-slack-signature": signature,
    },
    body,
  });
}

async function uploadsOf(t: ReturnType<typeof backend>, team: string) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("uploads")
      .withIndex("by_organization", (q) => q.eq("organizationId", team))
      .collect(),
  );
}

describe("a video sent to the Slack app", () => {
  test("is copied into the bucket in parts, joins the Library, and the thread hears it", async () => {
    const { t, team, maya } = await studio();
    slackFiles.F0EP12 = { name: "Episode 12.mp4", mimetype: "video/mp4", size: 20 * MIB };
    const answer = await sent(t, dm([{ id: "F0EP12" }]));
    expect(answer.status).toBe(200);
    await settle(t);

    expect(downloads).toEqual([
      { url: "https://files.slack.test/F0EP12/download", auth: `Bearer ${TOKEN}` },
    ]);
    // Parts of 8 MiB or a little more, as the pieces fall, the last whatever is left:
    // never the whole file at once.
    expect(parts.map((part) => part.bytes)).toEqual([9 * MIB, 9 * MIB, 2 * MIB]);
    const [upload] = await uploadsOf(t, team);
    expect(upload).toMatchObject({
      fileName: "Episode 12.mp4",
      contentType: "video/mp4",
      size: 20 * MIB,
      status: "ready",
      source: "slack",
      createdBy: maya.id,
    });
    expect(upload!.partsUploadId).toBeUndefined();
    const item = await t.run(async (ctx) =>
      ctx.db
        .query("libraryItems")
        .withIndex("by_upload", (q) => q.eq("uploadId", upload!._id))
        .first(),
    );
    expect(item).not.toBeNull();
    const told = calls.find((call) => call.method === "chat.postMessage")!;
    expect(told.body).toMatchObject({ channel: "D0MAYA", thread_ts: "1700000000.0100" });
    expect(String(told.body.text)).toContain(
      `Got Episode 12.mp4. It is in the Library as <https://dash.test/library/${item!._id}|${item!.shortId}>`,
    );
  });

  test("Slack sending the same message again copies it once", async () => {
    const { t, team } = await studio();
    slackFiles.F0ONE = { name: "One.mov", mimetype: "video/quicktime", size: MIB };
    await sent(t, dm([{ id: "F0ONE" }]));
    await sent(t, dm([{ id: "F0ONE" }]));
    await settle(t);
    expect(await uploadsOf(t, team)).toHaveLength(1);
  });

  test("images and documents are left to the agent", async () => {
    const { t, team } = await studio();
    slackFiles.F0PIC = { name: "Screenshot.png", mimetype: "image/png", size: MIB };
    await sent(t, dm([{ id: "F0PIC" }]));
    await settle(t);
    expect(await uploadsOf(t, team)).toHaveLength(0);
    expect(calls.some((call) => call.method === "chat.postMessage")).toBe(false);
  });

  test("someone the team does not know gets nothing copied", async () => {
    const { t, team } = await studio();
    slackFiles.F0X = { name: "X.mp4", mimetype: "video/mp4", size: MIB };
    await sent(t, dm([{ id: "F0X" }], "U0STRANGER"));
    await settle(t);
    expect(await uploadsOf(t, team)).toHaveLength(0);
  });

  test("a forged event is refused", async () => {
    const { t, team } = await studio();
    slackFiles.F0X = { name: "X.mp4", mimetype: "video/mp4", size: MIB };
    const answer = await sent(t, dm([{ id: "F0X" }]), "not-the-signing-secret-at-all-000");
    expect(answer.status).toBe(401);
    await settle(t);
    expect(await uploadsOf(t, team)).toHaveLength(0);
  });

  test("when Slack will not hand the file over, the thread is told and nothing is left behind", async () => {
    const { t, team } = await studio();
    slackFiles.F0NO = { name: "Locked.mp4", mimetype: "video/mp4", size: MIB, refuse: true };
    await sent(t, dm([{ id: "F0NO" }]));
    await settle(t);
    expect(await uploadsOf(t, team)).toHaveLength(0);
    const told = calls.find((call) => call.method === "chat.postMessage")!;
    expect(String(told.body.text)).toContain("Locked.mp4 could not be saved to the Library.");
    expect(String(told.body.text)).toContain("upload page");
  });
});

describe("which Slack events share files with the app", () => {
  const files = [{ id: "F1" }];
  test("a direct message, or a mention anywhere, in its thread", () => {
    expect(sharedFiles(JSON.stringify(dm(files)))).toMatchObject({
      slackUserId: "U0MAYA",
      channel: "D0MAYA",
      threadTs: "1700000000.0100",
    });
    const mention = {
      type: "event_callback",
      team_id: "T0SALT",
      event: {
        type: "app_mention",
        user: "U0MAYA",
        channel: "C0VIDEO",
        ts: "1700000000.0300",
        thread_ts: "1700000000.0200",
        files,
      },
    };
    expect(sharedFiles(JSON.stringify(mention))?.threadTs).toBe("1700000000.0200");
  });

  test("not a channel message (its mention copy is taken instead), a bot's, or one with no files", () => {
    const channel = dm(files);
    channel.event.channel_type = "channel";
    expect(sharedFiles(JSON.stringify(channel))).toBeNull();
    const bot = dm(files) as { event: Record<string, unknown> };
    bot.event.bot_id = "B1";
    expect(sharedFiles(JSON.stringify(bot))).toBeNull();
    expect(sharedFiles(JSON.stringify(dm([])))).toBeNull();
    expect(sharedFiles("not json")).toBeNull();
  });
});
