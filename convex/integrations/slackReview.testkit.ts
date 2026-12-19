// Shared setup for the slackReview tests: the stand-ins for outside services and the
// steps most tests start with. Not a function module: the dotted name keeps it out of deploys.
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { addPerson, addTeam, backend } from "../test.setup";

// Review activity in the team's Slack channel: an owner picks the channel, new reviews,
// client feedback and mentions are posted there with each comment thread as its own
// Slack thread, and a teammate's reply in that Slack thread comes back into the review.

const TOKEN = "xoxb-1111-2222-good";
const SIGNING = "0123456789abcdef0123456789abcdef";
const CLIP = "https://files.example/opening_hello.mp4";

type Posted = {
  method: string;
  channel: string;
  text: string;
  thread_ts: string | null;
  ts: string;
  user: string | null;
  username: string | null;
};
export let posted: Posted[] = [];
export let joined: string[] = [];
export let calls: string[] = [];
let slackUsers: Record<string, { email?: string; name: string }> = {};
let nextTs = 1_700_000_000;
// Posts Slack is slow to answer, by a word in their text, as when Slack is busy.
let slowFor: string[] = [];
// Posts Slack cannot be reached for, by a word in their text.
let downFor: string[] = [];
const realSetTimeout = globalThis.setTimeout;

beforeEach(() => {
  vi.useFakeTimers();
  process.env.CONNECTIONS_SECRET = "a-connections-secret-of-at-least-32-chars";
  process.env.SLACK_API_URL = "https://slack.test/api/";
  posted = [];
  joined = [];
  calls = [];
  slackUsers = {};
  slowFor = [];
  downFor = [];
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const method = String(input).replace("https://slack.test/api/", "");
    const params = new URLSearchParams(String(init?.body ?? ""));
    calls.push(method);
    switch (method) {
      case "auth.test":
        return Response.json({ ok: true, team_id: "T0SALT", team: "Salt House", user_id: "U0BOT" });
      case "conversations.list":
        return Response.json({
          ok: true,
          channels: [
            { id: "C0VIDEO", name: "video-team", is_private: false },
            { id: "G0CLIENT", name: "client-x", is_private: true },
          ],
          response_metadata: { next_cursor: "" },
        });
      case "conversations.join":
        joined.push(params.get("channel") ?? "");
        return Response.json({ ok: true });
      case "chat.postMessage":
      case "chat.postEphemeral": {
        if (downFor.some((word) => params.get("text")?.includes(word))) {
          throw new TypeError("fetch failed");
        }
        if (slowFor.some((word) => params.get("text")?.includes(word))) {
          await new Promise((resolve) => realSetTimeout(resolve, 50));
        }
        const ts = `${++nextTs}.000100`;
        posted.push({
          method,
          channel: params.get("channel") ?? "",
          text: params.get("text") ?? "",
          thread_ts: params.get("thread_ts"),
          user: params.get("user"),
          username: params.get("username"),
          ts,
        });
        return Response.json({ ok: true, ts });
      }
      case "users.lookupByEmail": {
        const found = Object.entries(slackUsers).find(
          ([, user]) => user.email === params.get("email"),
        );
        return Response.json(
          found ? { ok: true, user: { id: found[0] } } : { ok: false, error: "users_not_found" },
        );
      }
      case "users.info": {
        const user = slackUsers[params.get("user") ?? ""];
        return Response.json(
          user
            ? {
                ok: true,
                user: {
                  id: params.get("user"),
                  is_bot: false,
                  profile: { ...user, display_name: user.name },
                },
              }
            : { ok: false, error: "user_not_found" },
        );
      }
      default:
        return Response.json({ ok: false, error: "unknown_method" });
    }
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete process.env.CONNECTIONS_SECRET;
  delete process.env.SLACK_API_URL;
});

// The clock is the test's own from the start, so work scheduled for later (the chat
// pool's next round) always runs when the test waits for it.
export async function settled(t: ReturnType<typeof backend>) {
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

export async function setUp({ channel = true } = {}) {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const jordan = await addPerson(t, "Jordan Lee", [team], "owner");
  const dev = await addPerson(t, "Dev Patel", [team], "member");
  slackUsers = {
    U0JORDAN: { email: "jordan.lee@example.test", name: "Jordan" },
    U0DEV: { email: "dev.patel@example.test", name: "Dev" },
    U0SAM: { email: "sam@elsewhere.test", name: "Sam" },
  };
  await jordan.as.action(api.integrations.slack.connect, {
    organizationId: team,
    botToken: TOKEN,
    signingSecret: SIGNING,
  });
  if (channel) {
    await jordan.as.action(api.integrations.slackReview.setAlertChannel, {
      organizationId: team,
      channelId: "C0VIDEO",
    });
  }
  posted = [];
  return { t, team, jordan, dev };
}

export async function openRoom(setup: Awaited<ReturnType<typeof setUp>>) {
  const reviewId = await setup.jordan.as.mutation(api.review.reviews.create, {
    organizationId: setup.team,
    title: "Weekly clips",
    urls: [CLIP],
  });
  const review = await setup.jordan.as.query(api.review.reviews.get, { reviewId });
  return { reviewId, clipId: review!.clips[0]._id as Id<"reviewClips"> };
}

/** Sends a Slack event to the dashboard the way Slack does: signed with the app's secret. */
export async function slackEvent(
  t: ReturnType<typeof backend>,
  event: Record<string, unknown>,
  secret = SIGNING,
) {
  const body = JSON.stringify({ type: "event_callback", team_id: "T0SALT", event });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex")}`;
  return await t.fetch("/slack/events", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-slack-request-timestamp": timestamp,
      "x-slack-signature": signature,
    },
    body,
  });
}

/** For tests in other files, which cannot reassign `posted` themselves. */
export function setPosted(value: typeof posted) {
  posted = value;
}

/** For tests in other files, which cannot reassign `slowFor` themselves. */
export function setSlowFor(value: typeof slowFor) {
  slowFor = value;
}

/** For tests in other files, which cannot reassign `downFor` themselves. */
export function setDownFor(value: typeof downFor) {
  downFor = value;
}
