import { afterEach, describe, expect, test, vi } from "vitest";
import { sendDirect } from "./discordApi";
import { fetchRetryingOn429, MAX_RETRY_WAIT_MS, retryAfterMs } from "./retryAfter";
import { postMessage } from "./slackApi";

/**
 * A chat post answered 429 is sent once more after the wait Slack or Discord asks for
 * (dash-okrp.7); any other failure is not, since that post may have reached the chat.
 */
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.SLACK_API_URL;
  delete process.env.DISCORD_API_URL;
  delete process.env.DISCORD_BOT_TOKEN;
});

const limited = (seconds: string) =>
  new Response("rate limited", { status: 429, headers: { "retry-after": seconds } });

describe("a 429", () => {
  test("is tried once more after the wait it asks for", async () => {
    const answers = [limited("1.5"), Response.json({ ok: true })];
    const send = vi.fn(async () => answers.shift()!);
    const waited: number[] = [];
    const response = await fetchRetryingOn429(send, async (ms) => {
      waited.push(ms);
    });
    expect(response.status).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
    expect(waited).toEqual([1_500]);
  });

  test("is tried only once more, and not when the wait asked is too long", async () => {
    const again = vi.fn(async () => limited("0"));
    expect((await fetchRetryingOn429(again, async () => {})).status).toBe(429);
    expect(again).toHaveBeenCalledTimes(2);

    const long = vi.fn(async () => limited(String(MAX_RETRY_WAIT_MS / 1000 + 1)));
    expect((await fetchRetryingOn429(long, async () => {})).status).toBe(429);
    expect(long).toHaveBeenCalledTimes(1);
  });

  test("other failures are not tried again", async () => {
    const send = vi.fn(async () => new Response("down", { status: 500 }));
    expect((await fetchRetryingOn429(send, async () => {})).status).toBe(500);
    expect(send).toHaveBeenCalledTimes(1);
  });

  test("reads Retry-After seconds, and waits a second when it is missing", () => {
    expect(retryAfterMs(limited("2"))).toBe(2_000);
    expect(retryAfterMs(new Response(null, { status: 429 }))).toBe(1_000);
  });
});

describe("chat posts", () => {
  test("a Slack message answered 429 lands on the second try", async () => {
    process.env.SLACK_API_URL = "https://slack.test/api/";
    const answers = [limited("0"), Response.json({ ok: true, ts: "1700000000.000100" })];
    const fetched = vi.fn(async () => answers.shift()!);
    vi.stubGlobal("fetch", fetched);
    expect(await postMessage("xoxb-1", { channel: "C1", text: "Ready for review" })).toBe(
      "1700000000.000100",
    );
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  test("a Discord direct message answered 429 lands on the second try", async () => {
    process.env.DISCORD_API_URL = "https://discord.test/api";
    process.env.DISCORD_BOT_TOKEN = "bot-token";
    const answers = [
      Response.json({ id: "dm-1" }),
      limited("0"),
      Response.json({ id: "message-1" }),
    ];
    const fetched = vi.fn(async () => answers.shift()!);
    vi.stubGlobal("fetch", fetched);
    expect(await sendDirect("user-1", { content: "Ready", components: [] })).toEqual({
      channel: "dm-1",
      message: "message-1",
    });
    expect(fetched).toHaveBeenCalledTimes(3);
  });

  test("a Slack message that failed otherwise is not sent again", async () => {
    process.env.SLACK_API_URL = "https://slack.test/api/";
    const fetched = vi.fn(async () => new Response("bad gateway", { status: 502 }));
    vi.stubGlobal("fetch", fetched);
    expect(await postMessage("xoxb-1", { channel: "C1", text: "Ready" })).toBeNull();
    expect(fetched).toHaveBeenCalledTimes(1);
  });
});
