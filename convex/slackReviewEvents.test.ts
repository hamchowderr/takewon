import { describe, expect, test } from "vitest";
import { notOnTeamText, removesApp, threadReplyOf } from "./integrations/slackReview";

const reply = { type: "message", user: "U1", channel: "C1", ts: "2.0", thread_ts: "1.0" };

describe("which Slack events a review takes", () => {
  test("a person's reply in a thread is taken", () => {
    expect(threadReplyOf({ ...reply, text: "Looks good" })).toEqual({
      user: "U1",
      channel: "C1",
      ts: "2.0",
      threadTs: "1.0",
      text: "Looks good",
    });
  });

  test("edits, bots, top-level posts and other events are not", () => {
    expect(threadReplyOf({ ...reply, subtype: "message_changed" })).toBeNull();
    expect(threadReplyOf({ ...reply, bot_id: "B1" })).toBeNull();
    expect(threadReplyOf({ ...reply, thread_ts: "2.0" })).toBeNull();
    expect(threadReplyOf({ ...reply, thread_ts: undefined })).toBeNull();
    expect(threadReplyOf({ ...reply, user: undefined })).toBeNull();
    expect(threadReplyOf({ ...reply, type: "reaction_added" })).toBeNull();
  });

  test("removing the app or its bot token forgets the workspace; a person's token does not", () => {
    expect(removesApp({ type: "app_uninstalled" })).toBe(true);
    expect(removesApp({ type: "tokens_revoked", tokens: { bot: ["U0BOT"] } })).toBe(true);
    expect(removesApp({ type: "tokens_revoked", tokens: { bot: [] } })).toBe(false);
    expect(removesApp({ type: "message" })).toBe(false);
  });

  test("says why a reply stays in Slack", () => {
    expect(notOnTeamText("sam@elsewhere.test")).toMatch(/sam@elsewhere.test is not on the team/);
    expect(notOnTeamText(null)).toMatch(/could not read your Slack email address/);
  });
});
