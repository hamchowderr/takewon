import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { reachableFromActivity } from "./discordActivity";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit, fakeToolkitStorage } from "../test.toolkit";

// The upload page as a Discord Activity (discordActivity.ts): on a dashboard whose bucket
// is mapped in the Developer Portal, the upload message's button opens the page inside
// Discord, and the Activity gets the key to the person's open link once Discord says who
// they are. Discord is a stand-in here.

type Call = { method: string; body: Record<string, unknown> };
let calls: Call[] = [];
let toolkit: ReturnType<typeof fakeToolkitStorage> | null = null;
let current: ReturnType<typeof backend> | null = null;
// Who Discord says signed in, for each code.
let codes: Record<string, string> = {};

beforeEach(() => {
  process.env.CONNECTIONS_SECRET = "a-connections-secret-of-at-least-32-chars";
  process.env.SITE_URL = "https://dash.test";
  process.env.DISCORD_API_URL = "https://discord.test/api";
  process.env.DISCORD_BOT_TOKEN = "discord-bot";
  process.env.DISCORD_CLIENT_ID = "1572508054010855424";
  process.env.DISCORD_CLIENT_SECRET = "a-discord-client-secret";
  process.env.DISCORD_ACTIVITY_STORAGE_HOST = "r2.example";
  calls = [];
  codes = { "good-code": "D0MAYA" };
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "https://discord.test/api/oauth2/token") {
      const body = Object.fromEntries(new URLSearchParams(String(init?.body)));
      const who = codes[body.code ?? ""];
      if (!who || body.client_secret !== "a-discord-client-secret") {
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      }
      return Response.json({ access_token: `token-${who}` });
    }
    if (url === "https://discord.test/api/users/@me") {
      const auth = new Headers(init?.headers).get("authorization") ?? "";
      return Response.json({ id: auth.replace("Bearer token-", "") });
    }
    if (url.startsWith("https://discord.test/api")) {
      calls.push({
        method: `${init?.method} ${url}`,
        body: JSON.parse(String(init?.body ?? "{}")),
      });
      return Response.json({ id: "msg-1" });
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
  delete process.env.DISCORD_BOT_TOKEN;
  delete process.env.DISCORD_CLIENT_ID;
  delete process.env.DISCORD_CLIENT_SECRET;
  delete process.env.DISCORD_ACTIVITY_STORAGE_HOST;
});

async function studio() {
  toolkit = fakeToolkitStorage();
  const t = backend();
  current = t;
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team], "owner");
  await connectToolkit(t, team, maya.id);
  await t.run(async (ctx) =>
    ctx.db.insert("discordPeople", {
      organizationId: team,
      userId: maya.id,
      discordUserId: "D0MAYA",
      discordName: "maya",
      linkedAt: Date.now(),
    }),
  );
  return { t, team, maya };
}

async function settle(t: ReturnType<typeof backend>) {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await t.finishAllScheduledFunctions(() => {});
}

function askKey(t: ReturnType<typeof backend>, code: string, channelId: string) {
  return t.fetch("/discord/activity-key", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, channelId }),
  });
}

describe("the upload page inside Discord", () => {
  test("the button opens the Activity, with the browser link beside it", async () => {
    const { t, team, maya } = await studio();
    const made = await maya.as.mutation(api.review.chatUploads.makeLink, {
      organizationId: team,
      chatRef: "discord:G0SALT:C0VIDEO",
    });
    await settle(t);
    const sent = calls.find((call) => call.method.endsWith("/channels/C0VIDEO/messages"))!;
    expect(sent.body.components).toEqual([
      {
        type: 1,
        components: [
          { type: 2, style: 1, label: "Choose files", custom_id: "takewon_upload_activity" },
          { type: 2, style: 5, label: "Open in browser", url: made.url },
        ],
      },
    ]);
  });

  test("in a thread, where Discord opens no Activity, it is a link", async () => {
    const { t, team, maya } = await studio();
    const made = await maya.as.mutation(api.review.chatUploads.makeLink, {
      organizationId: team,
      chatRef: "discord:G0SALT:C0VIDEO:T0ASK",
    });
    await settle(t);
    const sent = calls.find((call) => call.method.endsWith("/channels/T0ASK/messages"))!;
    expect(sent.body.components).toEqual([
      { type: 1, components: [{ type: 2, style: 5, label: "Choose files", url: made.url }] },
    ]);
  });

  test("without the bucket mapped, it stays a link", async () => {
    delete process.env.DISCORD_ACTIVITY_STORAGE_HOST;
    const { t, team, maya } = await studio();
    const made = await maya.as.mutation(api.review.chatUploads.makeLink, {
      organizationId: team,
      chatRef: "discord:G0SALT:C0VIDEO",
    });
    await settle(t);
    const sent = calls.find((call) => call.method.endsWith("/channels/C0VIDEO/messages"))!;
    expect(sent.body.components).toEqual([
      { type: 1, components: [{ type: 2, style: 5, label: "Choose files", url: made.url }] },
    ]);
  });

  test("the Activity gets a key to the person's open link in that channel", async () => {
    const { t, team, maya } = await studio();
    await maya.as.mutation(api.review.chatUploads.makeLink, {
      organizationId: team,
      chatRef: "discord:G0SALT:C0VIDEO",
    });
    const config = await (await t.fetch("/discord/activity-config")).json();
    expect(config).toEqual({ clientId: "1572508054010855424", storageHost: "r2.example" });

    const answer = (await (await askKey(t, "good-code", "C0VIDEO")).json()) as { token: string };
    expect(answer.token).toMatch(/^[0-9a-f]{48}$/);
    const about = await t.query(api.review.chatUploads.about, { token: answer.token });
    expect(about).toMatchObject({ state: "open", teamName: "Salt House", app: "discord" });
  });

  test("a wrong code, someone not linked, or another channel gets no key", async () => {
    const { t, team, maya } = await studio();
    await maya.as.mutation(api.review.chatUploads.makeLink, {
      organizationId: team,
      chatRef: "discord:G0SALT:C0VIDEO",
    });
    codes["stranger-code"] = "D0STRANGER";
    const wrong = await (await askKey(t, "forged", "C0VIDEO")).json();
    expect(wrong).toEqual({ message: expect.stringContaining("did not sign you in") });
    const stranger = await (await askKey(t, "stranger-code", "C0VIDEO")).json();
    expect(stranger).toEqual({ message: expect.stringContaining("Link your Discord") });
    const elsewhere = await (await askKey(t, "good-code", "C0OTHER")).json();
    expect(elsewhere).toEqual({ message: expect.stringContaining("no open upload page") });
  });
});

describe("which storage the Activity can reach", () => {
  test("the mapped host, path-style or with the bucket in front", () => {
    expect(reachableFromActivity({ endpoint: "https://r2.example", bucket: "b" })).toBe(true);
    process.env.DISCORD_ACTIVITY_STORAGE_HOST = "b.r2.example";
    expect(reachableFromActivity({ endpoint: "https://r2.example", bucket: "b" })).toBe(true);
    expect(reachableFromActivity({ endpoint: "https://other.example", bucket: "b" })).toBe(false);
    expect(reachableFromActivity(null)).toBe(false);
    delete process.env.DISCORD_CLIENT_ID;
    expect(reachableFromActivity({ endpoint: "https://r2.example", bucket: "b" })).toBe(false);
  });
});
