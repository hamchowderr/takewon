import { afterEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({}) as Record<string, string | undefined>);
vi.mock("../../src/lib/env", () => ({ env }));

import {
  type AlertReplyAnswer,
  asAlertReply,
  replyTarget,
  useAlertRepliesDashboardForTests,
} from "../../src/mastra/takewon/alert-replies";
import { byPlatform } from "../../src/mastra/takewon/channels";

// Written answers to the dashboard's alerts in Discord and Telegram: a reply to an alert
// message goes to the dashboard with the message it answers; anything else is the agent's.

afterEach(() => {
  useAlertRepliesDashboardForTests();
});

function written(threadId: string, raw: unknown, text = "No, the ending matters.") {
  const post = vi.fn(async () => undefined);
  return {
    thread: { id: threadId, post } as never,
    message: {
      id: "m10",
      text,
      raw,
      author: { userId: "200", isBot: false, isMe: false },
    } as never,
    post,
  };
}

describe("a reply to an alert", () => {
  it("names what the dashboard needs to find the alert it answers", () => {
    // Discord's Gateway doesn't say what a message replies to: the chat and message go.
    expect(replyTarget("discord:@me:dm-1", "m10", { channel_id: "dm-1" })).toEqual({
      app: "discord",
      channelId: "dm-1",
      messageId: "m10",
    });
    expect(
      replyTarget("telegram:-100:7", "x", {
        chat: { id: -100 },
        reply_to_message: { message_id: 42 },
      }),
    ).toEqual({ app: "telegram", ref: "-100:42" });
    // Not a reply, a server channel, or another app: nothing.
    expect(replyTarget("telegram:-100:7", "x", { chat: { id: -100 } })).toBeNull();
    expect(replyTarget("discord:g1:c1", "m1", { channel_id: "c1" })).toBeNull();
    expect(replyTarget("teams:a:b", "m1", { reply_to_message: { message_id: 1 } })).toBeNull();
  });

  it("goes to the dashboard, which answers it, and the agent is not asked", async () => {
    const asked: Record<string, string>[] = [];
    useAlertRepliesDashboardForTests(async (body) => {
      asked.push(body);
      return { handled: true, message: "Declined." } satisfies AlertReplyAnswer;
    });
    const { thread, message, post } = written("telegram:-100:7", {
      chat: { id: -100 },
      reply_to_message: { message_id: 42 },
    });
    const next = vi.fn(async () => undefined);
    await byPlatform(thread, message, next, {} as never);
    expect(asked).toEqual([
      { app: "telegram", ref: "-100:42", platformUserId: "200", text: "No, the ending matters." },
    ]);
    expect(post).toHaveBeenCalledWith("Declined.");
    expect(next).not.toHaveBeenCalled();
  });

  it("a reply to anything but a tool ask is left for the agent", async () => {
    useAlertRepliesDashboardForTests(async () => ({ handled: false, message: null }));
    const { thread, message, post } = written("discord:@me:dm-1", { channel_id: "dm-1" });
    expect(await asAlertReply(thread, message)).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });
});
